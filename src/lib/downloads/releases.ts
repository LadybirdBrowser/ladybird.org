import {
  appleTeamID,
  aptKeyURL,
  attestationKeyURL,
  pacmanConfiguration,
  pacmanKeyURL,
  rpmKeyURL,
  repository,
  repositoryURL,
  signingKeys,
  windowsPublisher,
} from "./config";

export interface Download {
  platform: string;
  architecture?: string;
  name: string;
  url: string;
  size: number;
  sha256: string;
  attestation?: string;
  /** The Sigstore bundle of an attestation that release-tools signed itself. */
  attestation_bundle?: string;
  /** The detached OpenPGP signature of the file. */
  signature?: string;
  /** The oldest macOS the app runs on, e.g. "14.4". */
  minimum_macos_version?: string;
}

/** A system a repository installs on, e.g. "Fedora 44". */
export interface RepositorySystem {
  system: string;
  /** ID and VERSION_ID of the system's /etc/os-release. */
  id: string;
  version_id: string;
  architectures: string[];
}

/** Arch Linux and Arch Linux ARM have no VERSION_ID: they roll. */
export type PacmanSystem = Omit<RepositorySystem, "version_id">;

/** Ubuntu has a suite with a sources file of its own for every version. */
export interface AptSystem extends RepositorySystem {
  suite: string;
  sources: string;
}

/** The source code of a library under the LGPL that the release uses, as
 * its LICENSES.txt names it. */
export interface ThirdPartySource {
  name: string;
  url: string;
  size: number;
  sha256: string;
}

export interface AptRepository {
  key: string;
  package: string;
  systems: AptSystem[];
}

export interface RpmRepository {
  key: string;
  repository: string;
  package: string;
  systems: RepositorySystem[];
}

export interface PacmanRepository {
  key: string;
  /** The section of the repository, for /etc/pacman.conf. */
  configuration: string;
  package: string;
  systems: PacmanSystem[];
}

export interface FlatpakRepository {
  flatpakref: string;
  flatpakrepo: string;
  architectures: string[];
}

export interface Release {
  version: string;
  published: string;
  releaseNotes?: string;
  downloads: Download[];
  thirdPartySources: ThirdPartySource[];
  repositories: {
    apt?: AptRepository;
    rpm?: RpmRepository;
    pacman?: PacmanRepository;
    flatpak?: FlatpakRepository;
  };
}

export interface Manifest {
  format: 1;
  releases: Release[];
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected an object in the release manifest.");
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Expected text in the release manifest.");
  return value;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Expected a release list.");
  return value;
}

function strings(value: unknown): string[] {
  return list(value).map(string);
}

function url(value: unknown): string {
  const result = string(value);
  const parsed = new URL(result);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    throw new Error("Release links must use HTTPS without credentials.");
  return result;
}

function optional<T>(
  value: unknown,
  parse: (value: unknown) => T
): T | undefined {
  return value ? parse(value) : undefined;
}

function token(value: unknown): string {
  const result = string(value);
  if (!/^[a-zA-Z0-9._+-]+$/.test(result))
    throw new Error("Invalid package identifier.");
  return result;
}

function digest(value: unknown): string {
  const result = string(value);
  if (!/^[a-f0-9]{64}$/i.test(result)) throw new Error("Invalid SHA-256.");
  return result;
}

// Used as-is in verification commands, so only a plain file name will do.
function fileName(value: unknown): string {
  const result = string(value);
  if (!/^[^/\\\x00-\x1f]+$/.test(result) || result.startsWith("."))
    throw new Error("Invalid file name.");
  return result;
}

function size(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new Error("Invalid download size.");
  return Number(value);
}

function parseThirdPartySource(value: unknown): ThirdPartySource {
  const entry = record(value);
  return {
    name: fileName(entry["name"]),
    url: url(entry["url"]),
    size: size(entry["size"]),
    sha256: digest(entry["sha256"]),
  };
}

function parseDownload(value: unknown): Download {
  const entry = record(value);
  return {
    ...parseThirdPartySource(entry),
    platform: string(entry["platform"]),
    architecture: optional(entry["architecture"], string),
    attestation: optional(entry["attestation"], url),
    attestation_bundle: optional(entry["attestation_bundle"], url),
    signature: optional(entry["signature"], url),
    minimum_macos_version: optional(entry["minimum_macos_version"], osVersion),
  };
}

function osVersion(value: unknown): string {
  const result = string(value);
  if (!/^\d+(?:\.\d+)*$/.test(result))
    throw new Error("Invalid system version.");
  return result;
}

function parseSystem(value: unknown): RepositorySystem {
  const entry = record(value);
  return {
    system: string(entry["system"]),
    id: token(entry["id"]),
    version_id: token(entry["version_id"]),
    architectures: strings(entry["architectures"]),
  };
}

function parseApt(value: unknown): AptRepository {
  const apt = record(value);
  return {
    key: url(apt["key"]),
    package: token(apt["package"]),
    systems: list(apt["systems"]).map((value) => {
      const system = record(value);
      return {
        ...parseSystem(system),
        suite: token(system["suite"]),
        sources: url(system["sources"]),
      };
    }),
  };
}

function parseRpm(value: unknown): RpmRepository {
  const rpm = record(value);
  return {
    key: url(rpm["key"]),
    repository: url(rpm["repository"]),
    package: token(rpm["package"]),
    systems: list(rpm["systems"]).map(parseSystem),
  };
}

function parsePacman(value: unknown): PacmanRepository {
  const pacman = record(value);
  return {
    key: url(pacman["key"]),
    configuration: url(pacman["configuration"]),
    package: token(pacman["package"]),
    systems: list(pacman["systems"]).map((value) => {
      const system = record(value);
      return {
        system: string(system["system"]),
        id: token(system["id"]),
        architectures: strings(system["architectures"]),
      };
    }),
  };
}

function parseFlatpak(value: unknown): FlatpakRepository {
  const flatpak = record(value);
  return {
    flatpakref: url(flatpak["flatpakref"]),
    flatpakrepo: url(flatpak["flatpakrepo"]),
    architectures: strings(flatpak["architectures"]),
  };
}

function parseRepositories(value: unknown): Release["repositories"] {
  const entry = record(value);
  return {
    apt: optional(entry["apt"], parseApt),
    rpm: optional(entry["rpm"], parseRpm),
    pacman: optional(entry["pacman"], parsePacman),
    flatpak: optional(entry["flatpak"], parseFlatpak),
  };
}

/**
 * The release notes link, only if it is the release's page in this website's
 * repository: the manifest's link could otherwise send visitors anywhere.
 */
function releaseNotes(value: unknown, version: string): string | undefined {
  const notes = optional(value, url);
  return notes === `${repositoryURL}/releases/tag/${version}`
    ? notes
    : undefined;
}

function parseRelease(value: unknown): Release {
  const entry = record(value);
  const version = string(entry["version"]);
  if (!/^\d+(?:\.\d+)*$/.test(version)) throw new Error("Invalid version.");
  const published = string(entry["published"]);
  if (!Number.isFinite(Date.parse(published)))
    throw new Error("Invalid release date.");
  return {
    version,
    published,
    releaseNotes: releaseNotes(entry["release_notes"], version),
    downloads: list(entry["downloads"]).map(parseDownload),
    // A release that uses no library under the LGPL has none.
    thirdPartySources:
      optional(entry["third_party_sources"], (value) =>
        list(value).map(parseThirdPartySource)
      ) ?? [],
    repositories: parseRepositories(entry["repositories"]),
  };
}

function newestFirst(a: Release, b: Release): number {
  const left = a.version.split(".").map(Number);
  const right = b.version.split(".").map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export function parseManifest(value: unknown): Manifest {
  const document = record(value);
  if (document["format"] !== 1) throw new Error("Unsupported manifest format.");
  const releases = list(document["releases"]).map(parseRelease);
  releases.sort(newestFirst);
  if (
    new Set(releases.map((release) => release.version)).size !== releases.length
  )
    throw new Error("Duplicate release versions.");
  return { format: 1, releases };
}

export function normalizeArchitecture(architecture: string): string {
  if (["arm64", "aarch64"].includes(architecture)) return "arm64";
  if (["amd64", "x86_64", "x64"].includes(architecture)) return "x86_64";
  return architecture;
}

// Linux users know their CPU by the names `uname -m` prints, so use the common
// short forms of those. On a Mac, Apple's own terms are the familiar ones, and
// on Windows, Microsoft's.
const architectureLabels: Record<string, Record<string, string>> = {
  arm64: { macOS: "Apple silicon", Windows: "Arm64", Linux: "ARM64" },
  x86_64: { macOS: "Intel", Windows: "x64", Linux: "x86-64" },
};

export function architectureLabel(
  architecture: string | undefined,
  platform: string
): string {
  if (!architecture) return "Any architecture";
  const labels = architectureLabels[normalizeArchitecture(architecture)];
  return labels ? (labels[platform] ?? labels["Linux"]!) : architecture;
}

function architectureOrder(architecture: string): number {
  const rank = ["x86_64", "arm64"].indexOf(normalizeArchitecture(architecture));
  return rank === -1 ? 2 : rank;
}

/** Distinct, normalized CPU names in a stable order: x86-64 first, then ARM64. */
export function architectureSet(architectures: string[]): string[] {
  return [...new Set(architectures.map(normalizeArchitecture))].sort(
    (a, b) => architectureOrder(a) - architectureOrder(b)
  );
}

/** A readable list of CPU names, e.g. "x86-64 and ARM64". */
export function architectureList(
  architectures: string[],
  platform: string
): string {
  const labels = architectureSet(architectures).map((each) =>
    architectureLabel(each, platform)
  );
  return new Intl.ListFormat("en", { type: "conjunction" }).format(labels);
}

/**
 * Every CPU any Linux method supports, and whether all methods support the
 * same ones. If they do, the page says so once instead of on every card.
 */
export function linuxArchitectures(release: Release): {
  all: string[];
  uniform: boolean;
} {
  const { flatpak, apt, rpm, pacman } = release.repositories;
  const images = appImages(release).map((file) => file.architecture ?? "");
  const sets = [
    flatpak?.architectures,
    images.length ? images : undefined,
    ...[apt, rpm, pacman].flatMap(
      (each) => each?.systems.map((system) => system.architectures) ?? []
    ),
  ]
    .filter((each): each is string[] => Boolean(each))
    .map((each) => architectureSet(each).join());
  const all = architectureSet(sets.flatMap((each) => each.split(",")));
  return { all, uniform: sets.every((each) => each === all.join()) };
}

type Supported = ReturnType<typeof linuxArchitectures>;

/**
 * The note on a card that supports fewer CPUs than the others, e.g. "x86-64
 * only", or nothing. Supported CPUs are stated once, in the intro.
 */
export function architectureNote(
  architectures: string[],
  supported: Supported
): string {
  return !supported.uniform &&
    architectureSet(architectures).length < supported.all.length
    ? `${architectureList(architectures, "Linux")} only`
    : "";
}

/**
 * The note on a card of a repository that serves several systems, e.g.
 * Fedora versions. If the systems support the same CPUs, the note is the
 * card's; otherwise it names each system with fewer CPUs, e.g. "Fedora 45:
 * x86-64 only".
 */
export function systemsNote(
  systems: { system: string; architectures: string[] }[],
  supported: Supported
): string {
  const sets = new Set(
    systems.map((system) => architectureSet(system.architectures).join())
  );
  if (sets.size === 1)
    return architectureNote(systems[0]!.architectures, supported);
  return systems
    .map((system) => [
      system.system,
      architectureNote(system.architectures, supported),
    ])
    .filter(([, note]) => note)
    .map(([name, note]) => `${name}: ${note}`)
    .join("; ");
}

/**
 * The note on the Arch card. Each system is for a CPU of its own: Arch Linux
 * for x86-64, Arch Linux ARM for ARM64. So it names only what all of them
 * together lack.
 */
export function pacmanNote(
  pacman: PacmanRepository,
  supported: Supported
): string {
  return architectureNote(
    pacman.systems.flatMap((system) => system.architectures),
    supported
  );
}

/** One choice of Ubuntu versions that install the same way, e.g. "26.04+". */
export interface AptChoice {
  label: string;
  system: AptSystem;
}

/**
 * Ubuntu versions in a row that share a suite, sources file and CPUs install
 * the same way, so they are one choice. The newest one stands for the versions
 * after it too, e.g. "26.04+" for 26.04 and 26.10; one before it names its
 * range, e.g. "24.04–24.10".
 */
export function aptChoices(systems: AptSystem[]): AptChoice[] {
  const same = (a: AptSystem, b: AptSystem) =>
    a.suite === b.suite &&
    a.sources === b.sources &&
    architectureSet(a.architectures).join() ===
      architectureSet(b.architectures).join();
  const groups: AptSystem[][] = [];
  for (const system of systems) {
    const last = groups.at(-1);
    if (last && same(last[0]!, system)) last.push(system);
    else groups.push([system]);
  }
  return groups.map((group, index) => {
    const first = group[0]!.system;
    const label =
      group.length === 1
        ? first
        : index === groups.length - 1
          ? `${first}+`
          : `${first}–${group.at(-1)!.version_id}`;
    return { label, system: group[0]! };
  });
}

export function downloadsFor(release: Release, platform: string): Download[] {
  return release.downloads.filter((download) => download.platform === platform);
}

const isAppImage = (file: Download) =>
  file.platform === "Linux" && /\.AppImage$/.test(file.name);

export function appImages(release: Release): Download[] {
  return release.downloads.filter(isAppImage);
}

/**
 * The Linux downloads that no other tab shows, for the Other tab:
 * the Debian, RPM and pacman packages that the repositories install. The AppImages
 * have a tab of their own.
 */
export function otherDownloads(release: Release): Download[] {
  return release.downloads.filter(
    (file) => file.platform === "Linux" && !isAppImage(file)
  );
}

/** A file's size the way macOS's Finder shows it, e.g. "82.8 MB". */
export function sizeLabel(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

/** The file to offer on the homepage, if exactly one is published. */
export function onlyDownload(
  release: Release,
  platform: "macOS" | "Windows"
): Download | undefined {
  const files = downloadsFor(release, platform);
  return files.length === 1 ? files[0] : undefined;
}

/** The oldest macOS that every one of the files runs on, if they agree. */
export function macMinimum(files: Download[]): string | undefined {
  const versions = new Set(files.map((file) => file.minimum_macos_version));
  return versions.size === 1 ? files[0]?.minimum_macos_version : undefined;
}

export function hasLinux(release: Release): boolean {
  const { apt, rpm, pacman, flatpak } = release.repositories;
  return Boolean(apt || rpm || pacman || flatpak || appImages(release).length);
}

// Quote manifest values even after validation: these commands may be copied into a shell.
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

// PowerShell doubles a quote inside quotes, and takes curly ones for quotes too.
const quotePowerShell = (value: string) =>
  `'${value.replace(/['\u2018-\u201b]/g, "$&$&")}'`;

const quoteFor = (file: Download) =>
  file.platform === "Windows" ? quotePowerShell : quote;

// The name that wget and curl -O give a file.
const savedAs = (url: string) =>
  decodeURIComponent(new URL(url).pathname.split("/").pop()!);

// Where the APT instructions save the repository's key.
const aptKeyring = "/etc/apt/keyrings/ladybird.asc";

// release-tools has linked attestations in two ways: through GitHub's API and,
// since 2026.46.1, through Sigstore's search page. Both name the file's digest.
const attestationURLs = [
  /^https:\/\/api\.github\.com\/repos\/[\w.-]+\/[\w.-]+\/attestations\/sha256:([a-f0-9]{64})$/i,
  /^https:\/\/search\.sigstore\.dev\/\?hash=sha256:([a-f0-9]{64})$/i,
];

/** Whether the attestation the manifest links is of this very file. */
function isAttested(file: Download): boolean {
  return attestationURLs.some(
    (pattern) =>
      pattern.exec(file.attestation ?? "")?.[1]?.toLowerCase() ===
      file.sha256.toLowerCase()
  );
}

export interface Check {
  /** What it checks, e.g. "Apple notarization and signer". */
  title: string;
  /** What the tool does with it. Text in backticks is code. */
  note?: string;
  /** A shell command. For a file, run in the folder that holds it. */
  command?: string;
  /** How to read the result. Text in backticks is output or a command. */
  outcome: string;
  /** The value the result should match, shown below the outcome, which
   * names it ("Expected hash:"). */
  expected?: string;
  /** Where to see the same evidence without running anything. */
  links?: { text: string; url: string }[];
}

/**
 * Checks an attestation that release-tools signed itself, with the public key
 * that this website serves rather than one from the download site. cosign reads
 * the bundle from a file only, and a file over 128 MiB only with a higher
 * COSIGN_MAX_ATTACHMENT_SIZE.
 */
function bundleCheck(
  file: Download,
  bundle: string,
  links: Check["links"]
): Check {
  const q = quoteFor(file);
  const saved = q(savedAs(bundle));
  const cosign = `cosign verify-blob-attestation --key ${q(attestationKeyURL)} --bundle ${saved} --type slsaprovenance1 ${q(file.name)}`;
  // In Windows PowerShell, curl without .exe is another command. macOS has
  // no wget, Ubuntu's desktop install no curl.
  const command =
    file.platform === "Windows"
      ? [
          `curl.exe -fsSLO ${q(bundle)}`,
          "$env:COSIGN_MAX_ATTACHMENT_SIZE = '1G'",
          cosign,
        ]
      : [
          file.platform === "macOS"
            ? `curl -fsSLO ${q(bundle)}`
            : `wget -qO ${saved} ${q(bundle)}`,
          `COSIGN_MAX_ATTACHMENT_SIZE=1G ${cosign}`,
        ];
  return {
    title: "Build attestation",
    command: command.join("\n"),
    outcome: "Should print `Verified OK`.",
    links,
  };
}

/**
 * Checks the signature of a package with the key that made it, if the key is
 * known: the signature inside an RPM, or the detached one of a Debian or
 * pacman package.
 */
function signatureCheck(file: Download): Check | undefined {
  if (/\.rpm$/i.test(file.name)) return rpmSignatureCheck(file);
  if (!file.signature) return undefined;
  if (/\.deb$/i.test(file.name))
    return detachedSignatureCheck(file, file.signature, "APT", aptKeyURL);
  if (/\.pkg\.tar\.zst$/i.test(file.name))
    return detachedSignatureCheck(file, file.signature, "pacman", pacmanKeyURL);
  return undefined;
}

/**
 * A detached signature, checked with the key of the repository that serves
 * the package. Arch Linux installs curl but not wget; Ubuntu the other way
 * around.
 */
function detachedSignatureCheck(
  file: Download,
  signatureURL: string,
  kind: "APT" | "pacman",
  keyURL: string
): Check {
  const fetch = kind === "pacman" ? "curl -fsSL" : "wget -qO-";
  const save = kind === "pacman" ? "curl -fsSLO" : "wget -q";
  return {
    title: "OpenPGP signature",
    note: `Signed with the key of Ladybird's ${kind} repository.`,
    links: [{ text: "Signature", url: signatureURL }, keyLink(keyURL)],
    command: [
      `${fetch} ${quote(keyURL)} | gpg --import`,
      `${save} ${quote(signatureURL)}`,
      `gpg --verify ${quote(savedAs(signatureURL))} ${quote(file.name)}`,
    ].join("\n"),
    outcome: `Should print \`Good signature from "Ladybird ${kind} repository"\`, with the key fingerprint:`,
    expected: kind === "pacman" ? signingKeys.pacman : signingKeys.apt,
  };
}

// rpm 6, which Fedora 44 ships, names the key by its fingerprint in lowercase.
function rpmSignatureCheck(file: Download): Check {
  const key = savedAs(rpmKeyURL);
  return {
    title: "RPM signature",
    note: "Signed with the key of Ladybird's RPM repository. The signature is part of the package, which DNF also checks.",
    links: [keyLink(rpmKeyURL)],
    command: [
      `wget -q ${quote(rpmKeyURL)}`,
      `sudo rpmkeys --import ${quote(key)}`,
      `rpmkeys --checksig --verbose ${quote(file.name)}`,
    ].join("\n"),
    outcome:
      "Should print `signature, key fingerprint:` and `OK`, with the key fingerprint:",
    expected: signingKeys.rpm.toLowerCase(),
  };
}

/** Checks for PowerShell, which every Windows has, of the file itself. */
function windowsChecks(file: Download): Check[] {
  const name = quotePowerShell(file.name);
  const checks: Check[] = [
    {
      title: "SHA-256",
      note: "Run these commands in PowerShell.",
      command: `Get-FileHash ${name} | Format-List Hash`,
      outcome: "Expected hash:",
      // As Get-FileHash prints it.
      expected: file.sha256.toUpperCase(),
    },
  ];
  if (/\.exe$/i.test(file.name))
    checks.push({
      title: "Windows signature and signer",
      command: `Get-AuthenticodeSignature ${name} | Format-List Status, SignerCertificate`,
      outcome: `Should print the status \`Valid\`, and a subject with \`CN=${windowsPublisher}\`.`,
    });
  return checks;
}

/** Checks for a shell on macOS or Linux, of the file itself. */
function unixChecks(file: Download): Check[] {
  const name = quote(file.name);
  // shasum ships with every macOS release; sha256sum with every Linux one.
  const hasher = file.platform === "macOS" ? "shasum -a 256" : "sha256sum";
  const checks: Check[] = [
    {
      title: "SHA-256",
      command: `${hasher} ${name}`,
      outcome: "Expected hash:",
      expected: file.sha256,
    },
  ];
  if (file.platform === "macOS" && /\.dmg$/i.test(file.name)) {
    // Notarized by Apple, and signed with Ladybird's Developer ID: a file
    // that another developer had notarized fails.
    const requirement = `notarized and anchor apple generic and certificate leaf[subject.OU] = "${appleTeamID}"`;
    checks.push({
      title: "Apple notarization and signer",
      command: `codesign --verify -v -R=${quote(requirement)} ${name}`,
      outcome: "Should print `explicit requirement satisfied`.",
    });
  }
  const signature = signatureCheck(file);
  if (signature) checks.push(signature);
  return checks;
}

export function verification(file: Download): Check[] {
  const checks =
    file.platform === "Windows" ? windowsChecks(file) : unixChecks(file);
  if (isAttested(file)) {
    // The attestation in Sigstore's public log, if the manifest links that.
    const links = file.attestation!.startsWith("https://search.sigstore.dev/")
      ? [{ text: "Sigstore log entry", url: file.attestation! }]
      : undefined;
    checks.push(
      file.attestation_bundle
        ? bundleCheck(file, file.attestation_bundle, links)
        : {
            // Attested by GitHub's build workflow.
            title: "Build attestation",
            command: `gh attestation verify ${quoteFor(file)(file.name)} --repo ${quote(repository)}`,
            outcome: "Should print `Verification succeeded!`.",
            links,
          }
    );
  }
  return checks;
}

// A key file, linked by its name, e.g. "ladybird.asc".
const keyLink = (url: string) => ({
  text: new URL(url).pathname.split("/").pop() || url,
  url,
});

// Commands for Linux use wget and gpg, which Ubuntu and Fedora Workstation both
// install by default (curl is missing from Ubuntu's desktop install). macOS
// has curl and no wget.

/** The signing key of a repository, with the fingerprint pinned for it. */
const keyCheck = (
  kind: keyof typeof signingKeys,
  url: string,
  note: string,
  command?: string
): Check => ({
  title: "Signing key",
  links: [keyLink(url)],
  note,
  command,
  outcome: "Expected fingerprint:",
  expected: signingKeys[kind],
});

export const flatpakKeyCheck = (flatpak: FlatpakRepository) =>
  keyCheck(
    "flatpak",
    flatpak.flatpakrepo,
    "Flatpak saves this key when it adds the repository.",
    // The key in the .flatpakref that the install command uses.
    `wget -qO- ${quote(flatpak.flatpakref)} | sed -n 's/^GPGKey=//p' | base64 -d | gpg --show-keys`
  );

export const aptKeyCheck = (apt: AptRepository) =>
  keyCheck(
    "apt",
    apt.key,
    "APT verifies the repository with this key. Check it after saving it, before `apt update`.",
    `gpg --show-keys ${aptKeyring}`
  );

export const rpmKeyCheck = (rpm: RpmRepository) =>
  keyCheck(
    "rpm",
    rpm.key,
    "DNF shows its fingerprint when it asks to import this key on first install."
  );

export const pacmanKeyCheck = (pacman: PacmanRepository) =>
  keyCheck(
    "pacman",
    pacman.key,
    "pacman verifies the repository and every package with this key.",
    `curl -fsSL ${quote(pacman.key)} | gpg --show-keys`
  );

export function flatpakCommand(flatpak: FlatpakRepository): string {
  return `flatpak install ${quote(flatpak.flatpakref)}`;
}

/** Makes a downloaded AppImage executable, in the folder that holds it. */
export function appImageCommand(file: Download): string {
  return `chmod +x ${quote(file.name)}`;
}

export function aptCommands(apt: AptRepository, system: AptSystem): string {
  // A key added by hand belongs in /etc/apt/keyrings (see sources.list(5)),
  // which the apt package creates. The repository's .sources files name this
  // path in Signed-By.
  return [
    `sudo wget -qO ${aptKeyring} ${quote(apt.key)}`,
    `sudo wget -qO /etc/apt/sources.list.d/ladybird.sources ${quote(system.sources)}`,
    `sudo apt update && sudo apt install ${apt.package}`,
  ].join("\n");
}

export function rpmCommands(rpm: RpmRepository): string {
  return [
    // DNF5's config-manager checks the file before saving it to the repository directory.
    `sudo dnf config-manager addrepo --from-repofile=${quote(rpm.repository)}`,
    `sudo dnf install ${rpm.package}`,
  ].join("\n");
}

/** The steps that add the pacman repository and install from it, in order. */
export function pacmanSteps(pacman: PacmanRepository) {
  return {
    // Commands that trust the repository's key, the one with the pinned
    // fingerprint only.
    key: [
      `curl -fsSLO ${quote(pacman.key)}`,
      `sudo pacman-key --add ${quote(savedAs(pacman.key))}`,
      `sudo pacman-key --lsign-key ${signingKeys.pacman}`,
    ].join("\n"),
    // The section to add to /etc/pacman.conf by hand.
    configuration: pacmanConfiguration,
    // Arch supports upgrading the whole system only, so the install does too.
    install: `sudo pacman -Syu ${pacman.package}`,
  };
}

export function isMobile(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

export function detectPlatform(userAgent: string): string | undefined {
  if (isMobile(userAgent)) return undefined;
  if (/Macintosh|Mac OS X/i.test(userAgent)) return "macOS";
  if (/Windows/i.test(userAgent)) return "Windows";
  if (/Linux|X11/i.test(userAgent)) return "Linux";
  return undefined;
}

/**
 * The CPU of the visitor's computer, normalized, if the browser tells.
 * Chromium's user agent string always claims x86-64 on Linux, so its client
 * hints, where given, come first: "x86" or "arm" with a bitness of "64".
 * Firefox's user agent string names the CPU, e.g. "Linux aarch64".
 */
export function detectArchitecture(
  userAgent: string,
  hints?: { architecture?: string; bitness?: string }
): string | undefined {
  if (hints?.architecture && hints.bitness === "64") {
    if (hints.architecture === "arm") return "arm64";
    if (hints.architecture === "x86") return "x86_64";
  }
  if (/\b(aarch64|arm64)\b/i.test(userAgent)) return "arm64";
  if (/\b(x86_64|amd64)\b/i.test(userAgent)) return "x86_64";
  return undefined;
}

// The short form, e.g. "Nov 30, 2026", leaves room beside the platform tabs
// for the link to the release notes.
export function formatDate(published: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(published));
}
