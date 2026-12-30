import { desktopUserAgent, loadReleases } from "./client";
import { windowsMinimum } from "./config";
import {
  appImageCommand,
  appImages,
  aptChoices,
  aptCommands,
  aptKeyCheck,
  architectureLabel,
  architectureNote,
  architectureList,
  architectureSet,
  detectArchitecture,
  detectPlatform,
  downloadsFor,
  flatpakCommand,
  flatpakKeyCheck,
  formatDate,
  hasLinux,
  linuxArchitectures,
  macMinimum,
  normalizeArchitecture,
  isMobile,
  otherDownloads,
  pacmanNote,
  pacmanSteps,
  systemsNote,
  pacmanKeyCheck,
  rpmCommands,
  rpmKeyCheck,
  sizeLabel,
  verification,
  type Check,
  type Download,
  type Manifest,
  type Release,
} from "./releases";

const root = document.querySelector<HTMLElement>("[data-downloads]");
if (root) setUp(root);

function setUp(root: HTMLElement) {
  function find<T extends HTMLElement = HTMLElement>(
    selector: string,
    scope: ParentNode = root
  ): T {
    const result = scope.querySelector<T>(selector);
    if (!result) throw new Error(`Missing download element: ${selector}`);
    return result;
  }
  const slot = (name: string) => find(`[data-slot="${name}"]`);
  const field = <T extends HTMLElement = HTMLElement>(
    scope: ParentNode,
    name: string
  ) => find<T>(`[data-field="${name}"]`, scope);

  function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text = ""
  ): HTMLElementTagNameMap[K] {
    const result = document.createElement(tag);
    if (className) result.className = className;
    result.textContent = text;
    return result;
  }

  function instantiate(name: string): DocumentFragment {
    const template = find<HTMLTemplateElement>(`[data-template="${name}"]`);
    return template.content.cloneNode(true) as DocumentFragment;
  }

  // ---- Feedback ----

  const toast = find("[data-toast]");
  let toastTimer: number | undefined;
  function notify(message: string) {
    toast.textContent = message;
    toast.dataset["visible"] = "";
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      delete toast.dataset["visible"];
    }, 3000);
  }

  function copyButton(button: HTMLButtonElement, text: string, what: string) {
    const label = button.textContent ?? "Copy";
    button.setAttribute("aria-label", `Copy ${what}`);
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "Copied";
        button.dataset["copied"] = "";
        notify(`Copied ${what}`);
        setTimeout(() => {
          button.textContent = label;
          delete button.dataset["copied"];
        }, 2000);
      } catch {
        notify("Couldn’t access the clipboard. Select the text to copy it.");
      }
    });
  }

  function link(anchor: HTMLAnchorElement, url: string) {
    anchor.href = url;
    return anchor;
  }

  // ---- Building blocks ----

  /** Shows commands one per line, so that they wrap between arguments. */
  function showCommands(code: HTMLElement, text: string) {
    code.replaceChildren(
      ...text.split("\n").map((line) => {
        const block = element("span", "command__line");
        block.append(
          ...line.split(" ").flatMap((word, index) => {
            // A path or URL may also break after a slash.
            const pieces = word.split(/(?<=\/)(?!\/)/);
            const span = element("span", "command__word");
            if (pieces.length === 1) span.textContent = word;
            else
              span.append(
                ...pieces.map((piece) =>
                  element("span", "command__piece", piece)
                )
              );
            return index ? [" ", span] : [span];
          })
        );
        return block;
      })
    );
  }

  /**
   * Commands in a box with a Copy button. Text in backticks in the title is
   * code, as in the checks. Text for a file is shown as it is: no prompts, and
   * no wrapping.
   */
  function command(
    text: string,
    title: string,
    what: string,
    forFile = false
  ): DocumentFragment {
    const fragment = instantiate("command");
    withCode(field(fragment, "title"), title);
    if (forFile) field(fragment, "code").textContent = text;
    else showCommands(field(fragment, "code"), text);
    copyButton(field<HTMLButtonElement>(fragment, "copy"), text, what);
    return fragment;
  }

  // ---- Verification ----

  let verifyCount = 0;

  /** Text with commands and output in backticks, which become code. */
  function withCode(target: HTMLElement, text: string) {
    text.split("`").forEach((part, index) => {
      target.append(index % 2 ? element("code", "", part) : part);
    });
  }

  /** One check: what it checks, the command, and how to read the result. */
  function checkItem(check: Check, subject: string) {
    const item = instantiate("verify-check");
    field(item, "title").textContent = check.title;
    if (check.note) {
      field(item, "note").hidden = false;
      withCode(field(item, "note"), check.note);
    }
    if (check.command) {
      field(item, "command-row").hidden = false;
      showCommands(field(item, "command"), check.command);
      // Named after the tool that checks, on the last line, e.g. "codesign"
      // or "gh attestation verify", after any variables it is given.
      const words = check.command
        .split("\n")
        .at(-1)!
        .split(" ")
        .filter((word) => !/^[A-Z_]+=/.test(word));
      const tool = words
        .slice(
          0,
          words.findIndex((word) => /^[-'/]/.test(word))
        )
        .join(" ");
      copyButton(
        field<HTMLButtonElement>(item, "command-copy"),
        check.command,
        `${tool || words[0]} command for ${subject}`
      );
    }
    withCode(field(item, "outcome"), check.outcome);
    if (check.expected) {
      field(item, "expected").hidden = false;
      field(item, "expected-text").textContent = check.expected;
      copyButton(
        field<HTMLButtonElement>(item, "expected-copy"),
        check.expected,
        `${check.outcome.replace(/:$/, "").toLowerCase()} for ${subject}`
      );
    }
    field(item, "links").replaceChildren(
      ...(check.links ?? []).map(({ text, url }) =>
        link(element("a", "verify__link", text), url)
      )
    );
    return item;
  }

  /**
   * A panel of checks, for a file or for a repository, and the quiet toggle
   * that opens it, such as "Verify download". The caller puts the panel below
   * a card's footer or in a file row.
   */
  function checksPanel(
    checks: Check[],
    label: string,
    subject: string,
    file?: string
  ) {
    const fragment = instantiate("verify-file");
    if (file) field(fragment, "file").textContent = file;
    else field(fragment, "file").remove();
    field(fragment, "checks").replaceChildren(
      ...checks.map((check) => checkItem(check, subject))
    );
    const details = field(fragment, "details");
    const trigger = field<HTMLButtonElement>(
      instantiate("verify-trigger"),
      "trigger"
    );
    field(trigger, "label").textContent = label;
    trigger.setAttribute("aria-label", `${label}: ${subject}`);
    details.id = `verify-${++verifyCount}`;
    details.hidden = true;
    trigger.setAttribute("aria-controls", details.id);
    trigger.setAttribute("aria-expanded", "false");
    trigger.addEventListener("click", () => {
      const open = details.hidden;
      details.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
    });
    return { trigger, details };
  }

  function verify(file: Download, label: string) {
    const panel = checksPanel(verification(file), label, file.name, file.name);
    if (file.platform === "Windows")
      panel.details.dataset["shell"] = "PowerShell";
    return panel;
  }

  /** The signing key a package manager verifies a repository with. */
  function verifyKey(name: string, what: string, check: Check) {
    const { trigger, details } = checksPanel(
      [check],
      "Verify signing key",
      what
    );
    slot(`${name}-verify`).replaceChildren(details);
    return trigger;
  }

  /**
   * A row of a file list: the file, as the link that downloads it, its
   * size, and its checks, which link its signature if it has one.
   */
  function fileRow(file: Download): DocumentFragment {
    const fragment = instantiate("file");
    const anchor = link(field<HTMLAnchorElement>(fragment, "link"), file.url);
    anchor.textContent = file.name;
    field(fragment, "size").textContent = sizeLabel(file.size);
    const { trigger, details } = verify(file, "Verify");
    field(fragment, "verify").append(trigger);
    fragment.firstElementChild!.append(details);
    return fragment;
  }

  // ---- Architecture ----

  // The visitor's CPU, for which every card offers its file. A choice in one
  // card goes for all of them, which are all about one computer.
  const agent = desktopUserAgent();
  let architecture = detectArchitecture(agent);
  let architectureChosen = false;
  const offers = new Map<string, () => void>();

  function chooseArchitecture(chosen: string | undefined) {
    architecture = chosen;
    offers.forEach((show) => show());
  }

  // Chromium tells its CPU only when asked. Its answer counts unless the
  // visitor chose already.
  (
    navigator as Navigator & {
      userAgentData?: {
        getHighEntropyValues(
          hints: string[]
        ): Promise<{ architecture?: string; bitness?: string }>;
      };
    }
  ).userAgentData
    ?.getHighEntropyValues(["architecture", "bitness"])
    .then((values) => {
      if (!architectureChosen)
        chooseArchitecture(detectArchitecture(agent, values) ?? architecture);
    })
    .catch(() => {});

  const architecturesOf = (files: Download[]) =>
    architectureSet(files.map((file) => file.architecture ?? ""));
  const matches = (file: Download, chosen: string) =>
    normalizeArchitecture(file.architecture ?? "") === chosen;

  // ---- Sections ----

  function primaryButton(url: string, label: string): HTMLAnchorElement {
    const button = link(element("a", "btn btn--primary"), url);
    button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>`;
    button.append(label);
    return button;
  }

  /**
   * The footer of a card: facts on the left, if there are any, and the toggle
   * that opens the checks on the right.
   */
  function footer(name: string, facts: string[], trigger: HTMLButtonElement) {
    const line = element("span");
    facts.filter(Boolean).forEach((fact, index) => {
      line.append(
        ...(index ? [" · "] : []),
        element("span", "method__fact", fact)
      );
    });
    slot(`${name}-foot`).replaceChildren(line, trigger);
  }

  /** Fills a selector with one option for each choice, and returns those. */
  function options(
    selector: HTMLElement,
    choices: { value: string; text: string; chosen: () => void }[]
  ): HTMLInputElement[] {
    selector.querySelectorAll("label").forEach((each) => each.remove());
    return choices.map(({ value, text, chosen }) => {
      const input = element("input");
      input.type = "radio";
      input.name = selector.dataset["slot"]!;
      input.value = value;
      input.addEventListener("change", chosen);
      const label = element("label");
      label.append(input, text);
      selector.append(label);
      return input;
    });
  }

  /**
   * Fills a card's selector with the CPUs that it has files for, and returns
   * a function that shows one of them chosen: the visitor's, or else the
   * usual one. The selector stays hidden if there is nothing to choose.
   */
  function architectureSelector(
    name: string,
    platform: string,
    choices: string[],
    usual = choices[0] ?? ""
  ): () => string {
    const selector = slot(`${name}-architectures`);
    selector.hidden = choices.length < 2;
    const inputs = options(
      selector,
      choices.map((value) => ({
        value,
        text: architectureLabel(value, platform),
        chosen() {
          architectureChosen = true;
          chooseArchitecture(value);
        },
      }))
    );
    return () => {
      const chosen = choices.find((choice) => choice === architecture) ?? usual;
      inputs.forEach((input) => (input.checked = input.value === chosen));
      return chosen;
    };
  }

  // The cards whose checks are open.
  const opened = new Set<string>();

  /**
   * One download button, for the file of the visitor's CPU, with its name and
   * size beside it and its checks in the footer. If there are files for
   * several CPUs, a selector above the button shows that CPU chosen.
   */
  function offer(
    name: string,
    platform: string,
    files: Download[],
    label: string,
    shown?: (file: Download) => void
  ) {
    const choices = architecturesOf(files);
    const choose = architectureSelector(
      name,
      platform,
      choices,
      // Safari and Firefox don't tell the CPU of a Mac. Most have Apple's.
      platform === "macOS" && choices.includes("arm64") ? "arm64" : choices[0]
    );

    function show() {
      const chosen = choose();
      const file = files.find((each) => matches(each, chosen))!;
      const { trigger, details } = verify(file, "Verify download");
      // The checks stay open when another CPU is chosen, now for its file.
      trigger.addEventListener("click", () => {
        if (details.hidden) opened.delete(name);
        else opened.add(name);
      });
      if (opened.has(name)) {
        details.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
      }
      // Beside the button, the file that it downloads. Its CPU is in the
      // card's intro or chosen above the button already.
      const about = element("p", "method__file");
      about.append(
        element("span", "method__name", file.name),
        element("span", "", sizeLabel(file.size))
      );
      slot(`${name}-actions`).replaceChildren(
        primaryButton(file.url, label),
        about
      );
      footer(name, [], trigger);
      slot(`${name}-verify`).replaceChildren(details);
      shown?.(file);
    }
    offers.set(name, show);
    show();
  }

  /** A list of the packages for the visitor's CPU, or the one chosen above it. */
  function renderPackages(files: Download[]) {
    const choose = architectureSelector(
      "other",
      "Linux",
      architecturesOf(files.filter((file) => file.architecture))
    );
    // Each row is made once, so its checks stay open when it comes back.
    const rows = files.map((file) => ({
      file,
      row: fileRow(file).firstElementChild!,
    }));
    function show() {
      const chosen = choose();
      slot("linux-files").replaceChildren(
        ...rows
          .filter(({ file }) => !file.architecture || matches(file, chosen))
          .map(({ row }) => row)
      );
    }
    offers.set("other", show);
    show();
  }

  function renderMac(release: Release): boolean {
    const files = downloadsFor(release, "macOS");
    if (!files.length) return false;
    const chips = architectureList(architecturesOf(files), "macOS");
    const mac = files.every((file) => file.architecture)
      ? `a Mac with ${chips === "Intel" ? "an Intel processor" : chips}`
      : "";
    const minimum = macMinimum(files);
    const system = minimum ? `macOS ${minimum} or later` : "";
    slot("mac-requirement").textContent =
      system && mac
        ? `Ladybird for macOS requires ${system} on ${mac}.`
        : system || mac
          ? `Ladybird for macOS requires ${system || mac}.`
          : "Ladybird is available for macOS.";
    offer("mac", "macOS", files, "Download for macOS");
    return true;
  }

  function renderWindows(release: Release): boolean {
    const files = downloadsFor(release, "Windows");
    if (!files.length) return false;
    const processors = files.every((file) => file.architecture)
      ? ` on ${architectureList(architecturesOf(files), "Windows")}`
      : "";
    slot("windows-requirement").textContent =
      `Ladybird for Windows requires ${windowsMinimum} or later${processors}.`;
    offer("windows", "Windows", files, "Download for Windows");
    // Windows may stop the installer. The page says what to do once it is
    // downloaded, and not before, when it would only worry.
    slot("windows-actions").addEventListener("click", (event) => {
      if ((event.target as Element).closest("a"))
        find("[data-smartscreen]").hidden = false;
    });
    return true;
  }

  function renderLinux(release: Release): boolean {
    if (!hasLinux(release)) return false;
    const { flatpak, apt, rpm, pacman } = release.repositories;
    const method = (name: string) => find(`[data-method="${name}"]`);

    // Supported CPUs are stated once, in the intro. A card mentions them only
    // when it supports fewer than the others, e.g. "x86-64 only".
    const supported = linuxArchitectures(release);
    slot("linux-requirement").textContent =
      `Ladybird for Linux is available for ${architectureList(supported.all, "Linux")}.`;
    const only = (architectures: string[]) =>
      architectureNote(architectures, supported);
    const systemNames = (systems: { system: string }[]) =>
      new Intl.ListFormat("en").format(systems.map((system) => system.system));

    method("flatpak").hidden = !flatpak;
    if (flatpak) {
      slot("flatpak-action").replaceChildren(
        primaryButton(flatpak.flatpakref, "Install with Flatpak")
      );
      slot("flatpak-command").replaceChildren(
        command(
          flatpakCommand(flatpak),
          "Or from a terminal",
          "Flatpak install command"
        )
      );
      footer(
        "flatpak",
        ["Updates through Flatpak", only(flatpak.architectures)],
        verifyKey("flatpak", "Flatpak", flatpakKeyCheck(flatpak))
      );
    }

    method("apt").hidden = !apt?.systems.length;
    if (apt?.systems.length) {
      const key = verifyKey("apt", "Ubuntu packages", aptKeyCheck(apt));
      const choices = aptChoices(apt.systems).map(({ label, system }) => ({
        value: system.suite,
        text: label.replace(/^Ubuntu\s+/, ""),
        chosen() {
          slot("apt-command").replaceChildren(
            command(
              aptCommands(apt, system),
              label,
              `install commands for ${label}`
            )
          );
          footer(
            "apt",
            ["Updates through APT", only(system.architectures)],
            key
          );
        },
      }));
      // The newest version is the one chosen.
      options(slot("apt-suites"), choices).at(-1)!.checked = true;
      choices.at(-1)!.chosen();
    }

    method("rpm").hidden = !rpm;
    if (rpm) {
      slot("rpm-command").replaceChildren(
        command(
          rpmCommands(rpm),
          systemNames(rpm.systems),
          "Fedora install commands"
        )
      );
      footer(
        "rpm",
        ["Updates through DNF", systemsNote(rpm.systems, supported)],
        verifyKey("rpm", "Fedora packages", rpmKeyCheck(rpm))
      );
    }

    method("pacman").hidden = !pacman?.systems.length;
    if (pacman?.systems.length) {
      // Three steps, so that the section of pacman.conf is text that the
      // visitor adds by hand, not a command that writes it unseen.
      const steps = pacmanSteps(pacman);
      slot("pacman-command").replaceChildren(
        command(steps.key, "1. Trust the signing key", "key commands"),
        command(
          steps.configuration,
          "2. Add to the end of `/etc/pacman.conf`",
          "pacman.conf section",
          true
        ),
        command(
          steps.install,
          `3. Install on ${systemNames(pacman.systems)}`,
          "Arch install command"
        )
      );
      footer(
        "pacman",
        ["Updates through pacman", pacmanNote(pacman, supported)],
        verifyKey("pacman", "Arch packages", pacmanKeyCheck(pacman))
      );
    }

    const images = appImages(release);
    method("appimage").hidden = !images.length;
    if (images.length)
      offer("appimage", "Linux", images, "Download AppImage", (file) =>
        slot("appimage-command").replaceChildren(
          command(
            appImageCommand(file),
            "After downloading, make it executable",
            "chmod command for the AppImage"
          )
        )
      );

    const packages = otherDownloads(release);
    method("other").hidden = !packages.length;
    if (packages.length) renderPackages(packages);

    return true;
  }

  function renderSource(release: Release) {
    const list = slot("source-files");
    list.replaceChildren(...downloadsFor(release, "source").map(fileRow));
    // The LGPL libraries go in one collapsed row: few people need their source.
    const libraries = release.thirdPartySources;
    if (!libraries.length) return;
    const group = instantiate("third-party");
    field(group, "count").textContent =
      libraries.length === 1 ? "1 archive" : `${libraries.length} archives`;
    field(group, "files").replaceChildren(
      ...libraries.map((library) => fileRow({ ...library, platform: "source" }))
    );
    list.append(group);
  }

  // ---- Platform switcher ----

  // The visitor's platform comes first, also in the switch that shows while the
  // manifest loads. This goes before the tabs are listed, as the arrow keys
  // follow that list.
  const platform = detectPlatform(agent);
  root
    .querySelectorAll(`.platform-tabs [data-platform="${platform}"]`)
    .forEach((tab) => tab.parentElement!.prepend(tab));

  // Two rows of tabs: the platforms, and the ways to install on Linux. A tab
  // switches between the tabs of its own row.
  const tabs = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  );
  const panelFor = (tab: HTMLElement) =>
    find(`#${tab.getAttribute("aria-controls")}`);
  // What the address calls a tab, e.g. "linux-apt" for the panel
  // "panel-linux-apt".
  const nameOf = (tab: HTMLElement) =>
    tab.getAttribute("aria-controls")!.replace(/^panel-/, "");
  const rowOf = (tab: HTMLElement) =>
    tabs.filter((each) => each.parentElement === tab.parentElement);
  const linuxTab = find<HTMLButtonElement>("#tab-linux");

  function select(tab: HTMLButtonElement, focus = false, remember = false) {
    for (const each of rowOf(tab)) {
      const selected = each === tab;
      each.setAttribute("aria-selected", String(selected));
      each.tabIndex = selected ? 0 : -1;
      panelFor(each).hidden = !selected;
    }
    if (focus) tab.focus();
    if (remember) history.replaceState(null, "", `#${nameOf(tab)}`);
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => select(tab, false, true));
    tab.addEventListener("keydown", (event: KeyboardEvent) => {
      const visible = rowOf(tab).filter((each) => !each.hidden);
      const position = visible.indexOf(tab);
      // Where each key goes. Past either end is the other end.
      const target = (
        {
          ArrowRight: position + 1,
          ArrowLeft: position - 1,
          Home: 0,
          End: -1,
        } as Record<string, number>
      )[event.key];
      if (target === undefined) return;
      event.preventDefault();
      select(visible.at(target % visible.length)!, true, true);
    });
  });

  // A way to install counts only while the release is available for Linux.
  function tabFromHash(): HTMLButtonElement | undefined {
    const id = location.hash.slice(1);
    return tabs.find(
      (tab) =>
        !tab.hidden &&
        !(tab.dataset["method"] && linuxTab.hidden) &&
        nameOf(tab) === id
    );
  }

  // A way to install, e.g. #linux-appimage, shows on the Linux tab.
  function show(tab: HTMLButtonElement) {
    if (tab.dataset["method"]) select(linuxTab);
    select(tab);
  }

  window.addEventListener("hashchange", () => {
    const tab = tabFromHash();
    if (tab) show(tab);
  });

  // ---- Start ----

  function notice(text: string) {
    const platformNotice = find("[data-platform-notice]");
    platformNotice.hidden = false;
    platformNotice.textContent = text;
  }
  if (isMobile(agent))
    notice(
      "Ladybird runs on Windows, macOS, and Linux computers. Visit this page from one of those to download it."
    );

  function render(manifest: Manifest) {
    const [latest] = manifest.releases;
    if (!latest) throw new Error("No releases");
    slot("release-version").textContent = latest.version;
    const date = slot("release-date");
    date.setAttribute("datetime", latest.published);
    date.textContent = formatDate(latest.published);
    const notes = find<HTMLAnchorElement>('[data-slot="release-notes"]');
    notes.hidden = slot("release-notes-dot").hidden = !latest.releaseNotes;
    if (latest.releaseNotes) link(notes, latest.releaseNotes);
    find("#tab-macos").hidden = !renderMac(latest);
    linuxTab.hidden = !renderLinux(latest);
    const hasWindows = renderWindows(latest);
    find("#tab-windows").hidden = !hasWindows;
    // A release goes out without Windows if its Windows build failed.
    if (platform === "Windows" && !hasWindows)
      notice(`Ladybird ${latest.version} isn’t available for Windows yet.`);
    renderSource(latest);
    // The first way to install that the release has.
    const method = tabs.find((tab) => tab.dataset["method"] && !tab.hidden);
    if (method) select(method);
    const available = tabs.filter(
      (tab) => tab.dataset["platform"] && !tab.hidden
    );
    const detected = available.find(
      (tab) => tab.dataset["platform"] === platform
    );
    const initial = tabFromHash() ?? detected ?? available[0];
    if (initial) show(initial);
  }

  const loading = find("[data-loading]");
  const error = find("[data-error]");
  const content = find("[data-content]");

  async function initialize() {
    error.hidden = true;
    loading.hidden = false;
    root.setAttribute("aria-busy", "true");
    try {
      const manifest = await loadReleases();
      if (!manifest.releases.length) {
        loading.hidden = true;
        find("[data-empty]").hidden = false;
        return;
      }
      render(manifest);
      loading.hidden = true;
      content.hidden = false;
    } catch (reason) {
      console.error("Couldn’t show downloads:", reason);
      loading.hidden = true;
      error.hidden = false;
    } finally {
      root.removeAttribute("aria-busy");
    }
  }

  find("[data-retry]").addEventListener("click", () => void initialize());
  void initialize();
}
