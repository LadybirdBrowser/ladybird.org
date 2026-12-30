// Read in the visitor's browser. PUBLIC_RELEASES_URL replaces it at build time.
export const releasesURL =
  import.meta.env["PUBLIC_RELEASES_URL"] ||
  "https://download.ladybird.org/releases.json";

// Release builds come from this repository's workflows. Attestations are
// checked against it, never against a repository named by the manifest.
export const repository = "LadybirdBrowser/ladybird";
export const repositoryURL = `https://github.com/${repository}`;

// Who signs releases. These live here, not in the release manifest: a
// fingerprint served from the same host as its key proves nothing if that host
// is compromised, and changing these takes a commit to this website.
//
// OpenPGP fingerprints are written as `gpg --show-keys` and DNF's import
// prompt show them.
export const signingKeys = {
  apt: "4F3D5DFE64EBD9BB35D58FBDCF9EF7324C4B27AE",
  rpm: "5C9B16C67BF7A50B3EBD2EE172FC8B30AFFCACA6",
  pacman: "550627EF1D1AC4D98BE05171A91E4BECC1DB2672",
  flatpak: "9436EDD8A32302AD5B9BC80FD941A9B53C448496",
};

/**
 * The public key of the APT repository, which also signs the Debian packages.
 * It is public/keys/ladybird-apt.asc in this website's repository, so the key
 * that a signature is checked with never comes from the host that serves the
 * signature.
 */
export const aptKeyURL = "https://ladybird.org/keys/ladybird-apt.asc";

/**
 * The public key of the RPM repository, which also signs each RPM package
 * inside the file. It is public/keys/RPM-GPG-KEY-ladybird in this website's
 * repository, for the same reason as the APT key.
 */
export const rpmKeyURL = "https://ladybird.org/keys/RPM-GPG-KEY-ladybird";

/**
 * The public key of the pacman repository, which also signs each pacman
 * package with a detached signature. It is public/keys/ladybird-pacman.asc in
 * this website's repository, for the same reason as the APT key.
 */
export const pacmanKeyURL = "https://ladybird.org/keys/ladybird-pacman.asc";

/**
 * The section that adds the pacman repository to /etc/pacman.conf. The page
 * shows it for the visitor to add by hand, as the Arch Wiki does, rather than
 * a command that appends a file from the repository's host: pacman.conf can
 * also run commands as root (XferCommand) or turn signature checks off, so its
 * text lives here, where changing it takes a commit to this website.
 */
export const pacmanConfiguration = [
  "[ladybird]",
  "SigLevel = Required DatabaseRequired",
  "Server = https://pacman.ladybird.org/$arch",
].join("\n");

/**
 * What the Windows installer runs on, as MinVersion in release-tools'
 * windows/Ladybird.iss: build 17763. The release manifest doesn't say.
 */
export const windowsMinimum = "Windows 10 version 1809";

/** The publisher that signs the Windows installer. */
export const windowsPublisher = "Ladybird Browser Initiative";

/** The Apple Developer Team ID that signs the macOS disk image. */
export const appleTeamID = "KQT83NTQL8";

/**
 * The public key of release-tools' attestation key, which signs the
 * attestations that the release makes itself, such as the disk image's. It is
 * public/keys/ladybird-attestation.pub in this website's repository, where
 * anyone can compare it with what the site serves.
 */
export const attestationKeyURL =
  "https://ladybird.org/keys/ladybird-attestation.pub";
