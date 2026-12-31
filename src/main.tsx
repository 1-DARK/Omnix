import { useEffect, useState, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Home,
  Clock3,
  Bookmark,
  FileText,
  Sheet,
  Presentation,
  Image,
  FileCode2,
  BookOpen,
  FolderOpen,
  Plus,
  PanelLeft,
  Menu,
  Moon,
  Sun,
  Maximize,
  Keyboard,
  X,
  Search,
  LayoutGrid,
  List,
  Trash2,
  Share2,
  ShieldCheck,
  Settings,
  Camera,
  ArrowDown,
  ArrowUp,
  FileSearch,
  Download,
  type LucideIcon,
} from "lucide-react";
import {
  nameOf,
  category,
  ext,
  groups,
  useStore,
  set,
  refresh,
  clearLibrary,
  androidApp,
  libraryShareAction,
  needsFileSelection,
  isPrivate,
  privateReading,
  change,
  load,
  close,
  pick,
  fullscreen,
  warn,
  desktop,
  type Entry,
} from "./files";
import Viewer from "./Viewer";
import PdfTools from "./PdfTools";
import { useSidebarSwipe } from "./useSidebarSwipe";
import { appRelease, findUpdate, openMacUpdate, type Update } from "./updates";
import "@fontsource-variable/inter";
import "./style.css";
const icons: LucideIcon[] = [
  FileText,
  Sheet,
  Presentation,
  Image,
  FileCode2,
  BookOpen,
];
const sections = ["Home", "Recent", "Bookmarks", ...Object.keys(groups)];
const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl";
const shortcuts = [
  ["Open files", "O"],
  ["Close tab", "W"],
  ["Find", "F"],
  ["Zoom in / out", "+ / −"],
  ["Reset zoom", "0"],
  ["Toggle sidebar", "B"],
  ["Next tab", "]"],
  ["Previous tab", "["],
  ["Fullscreen", "F11"],
];
function IconButton({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      title={label}
      aria-label={label}
      className={"icon " + (active ? "selected" : "")}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function FileIcon({ path }: { path: string }) {
  let format = ext(path),
    index = Object.keys(groups).indexOf(category(path)!);
  let color =
    format === "pdf"
      ? "#eb4343"
      : ["#3777ed", "#14a16c", "#ed792b", "#9357df", "#52718d", "#ca58a1"][
          index
        ];
  return (
    <svg className="fileIcon" viewBox="0 0 36 40" style={{ color }}>
      <path
        d="M6 4Q6 1 9 1H23L33 11V36Q33 39 30 39H9Q6 39 6 36Z"
        fill="currentColor"
        opacity=".13"
      />
      <path d="M23 1V8Q23 11 26 11H33" fill="currentColor" opacity=".55" />
      <rect x="1" y="17" width="31" height="15" rx="3" fill="currentColor" />
      <text
        x="16.5"
        y="27.8"
        textAnchor="middle"
        fontWeight="800"
        fill="white"
        fontSize="9"
      >
        {format.slice(0, 4).toUpperCase()}
      </text>
    </svg>
  );
}
function Artwork() {
  return (
    <div className="art" aria-hidden>
      {["XLS", "DOC", "PDF", "IMG", "PPT"].map((s, i) => (
        <div className={"paper p" + i} key={s}>
          <div className="lines" />
          <strong>{s}</strong>
        </div>
      ))}
    </div>
  );
}
function size(n: number) {
  return n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KB"
      : (n / 1048576).toFixed(1) + " MB";
}
function Library() {
  const { section, rows } = useStore(),
    [query, search] = useState(""),
    [grid, layout] = useState(localStorage.layout === "grid");
  const [quick, chooseQuick] = useState<Entry | null>(null);
  const quickDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (quick) quickDialog.current?.showModal();
  }, [quick]);
  const dismissQuick = () => {
    quickDialog.current?.close();
    chooseQuick(null);
  };
  const [sort, order] = useState(""),
    [asc, reverse] = useState(true);
  const list = rows.filter(
    (r) =>
      (section === "Bookmarks"
        ? r.star
        : sections.indexOf(section) < 3 || category(r.path) === section) &&
      nameOf(r.path).toLowerCase().includes(query.toLowerCase()),
  );
  const value = (r: Entry) =>
    sort === "Name"
      ? nameOf(r.path).toLowerCase()
      : sort === "Type"
        ? ext(r.path)
        : sort === "Size"
          ? r.size
          : r.opened!;
  if (sort)
    list.sort(
      (a, b) =>
        (value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : 0) *
        (asc ? 1 : -1),
    );
  return (
    <main className="library">
      <div className="wrap">
        {sections.indexOf(section) < 3 && (
          <div
            className="libraryTabs phoneOnly"
            role="group"
            aria-label="Library"
          >
            {["Recent", "Bookmarks"].map((label) => (
              <button
                key={label}
                aria-pressed={
                  section === label ||
                  (section === "Home" && label === "Recent")
                }
                onClick={() =>
                  set({ section: label === "Recent" ? "Home" : label })
                }
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <header className="libraryHead">
          <h1>{section}</h1>
          <label className={"search" + (!rows.length ? " wideOnly" : "")}>
            <Search />
            <input
              id="search"
              placeholder="Search files"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query ? (
              <button aria-label="Clear search" onClick={() => search("")}>
                <X />
              </button>
            ) : (
              <kbd>{mod} F</kbd>
            )}
          </label>
        </header>
        {section === "Home" && !query && (
          <button className="drop wideOnly" onClick={pick}>
            <Artwork />
            <b>Drop files here</b>
            <span>
              or <em>browse files</em> on your device
            </span>
          </button>
        )}
        <header className={"sub" + (list.length ? "" : " wideOnly")}>
          <select
            className="phoneOnly sortFiles"
            aria-label="Sort files"
            value={sort}
            onChange={(e) => {
              order(e.target.value);
              reverse(e.target.value !== "Size");
            }}
          >
            <option value="">Last opened</option>
            <option value="Name">Name</option>
            <option value="Size">Largest first</option>
            <option value="Type">File type</option>
          </select>
          <h2 className="wideOnly">
            {query
              ? "Search results"
              : section === "Home"
                ? "Recent files"
                : "Files"}
          </h2>
          <div className="switch">
            <IconButton
              label="List view"
              active={!grid}
              onClick={() => {
                layout(false);
                localStorage.layout = "list";
              }}
            >
              <List />
            </IconButton>
            <IconButton
              label="Grid view"
              active={grid}
              onClick={() => {
                layout(true);
                localStorage.layout = "grid";
              }}
            >
              <LayoutGrid />
            </IconButton>
          </div>
        </header>
        {!list.length ? (
          <div className="empty libraryEmpty">
            <FileSearch className="wideOnly" />
            <span className="wideOnly">
              {query
                ? "No matching files"
                : section === "Bookmarks"
                  ? "Bookmark a file to find it here."
                  : "Open a file to see it here."}
            </span>
            <div className="phoneOnly start">
              {query ? (
                <FileSearch />
              ) : section === "Bookmarks" ? (
                <Bookmark />
              ) : (
                <img src="/library.svg" alt="" />
              )}
              <h2>
                {query
                  ? "No matching files"
                  : section === "Bookmarks"
                    ? "No bookmarks yet"
                    : sections.indexOf(section) < 3
                      ? "No recent files"
                      : `No ${section.toLowerCase()} yet`}
              </h2>
              <p>
                {query
                  ? "Try another file name."
                  : section === "Bookmarks"
                    ? "Tap the bookmark icon on a file to keep it here."
                    : "Open a file from your device to read it offline."}
              </p>
              {query ? (
                <button className="mobileOpen" onClick={() => search("")}>
                  Clear search
                </button>
              ) : (
                <button className="mobileOpen" onClick={pick}>
                  <FolderOpen />
                  Open files
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className={grid ? "cards" : "table"}>
            {!grid && (
              <div className="row labels wideOnly">
                {["Name", "Type", "Size", "Last opened"].map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      reverse(s === sort ? !asc : true);
                      order(s);
                    }}
                  >
                    {s}
                    {sort === s && (asc ? <ArrowUp /> : <ArrowDown />)}
                  </button>
                ))}
              </div>
            )}
            {list.map((r) => {
              const share = libraryShareAction(r.path);
              return (
                <div key={r.path} className={share ? "item canShare" : "item"}>
                  <button
                    className="row"
                    title={r.path}
                    onContextMenu={(event) => {
                      if (!desktop) {
                        event.preventDefault();
                        chooseQuick(r);
                        navigator.vibrate?.(12);
                      }
                    }}
                    onClick={() => {
                      if (!quick) void load(r.path);
                    }}
                  >
                    <span>
                      {r.thumbnail?.startsWith("data:image/jpeg;base64,") ? (
                        <img
                          className="fileIcon libraryThumb"
                          src={r.thumbnail}
                          alt=""
                        />
                      ) : (
                        <FileIcon path={r.path} />
                      )}
                      <span className="fileName">
                        <b>{nameOf(r.path)}</b>
                        <small className="phoneOnly">
                          {needsFileSelection(r.path)
                            ? "Select again to reopen"
                            : size(r.size)}
                          {r.opened &&
                            ` · ${new Date(r.opened).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
                        </small>
                      </span>
                    </span>
                    <span>{ext(r.path).toUpperCase()}</span>
                    <span>{size(r.size)}</span>
                    <span>
                      {r.opened
                        ? new Date(r.opened).toLocaleString(undefined, {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })
                        : ""}
                    </span>
                  </button>
                  <div className="actions">
                    {share && (
                      <a
                        className="icon shareFile"
                        href={share}
                        aria-label={`Share ${nameOf(r.path)}`}
                        title="Share file"
                      >
                        <Share2 />
                      </a>
                    )}
                    <IconButton
                      label="Remove from library"
                      onClick={() => change(r).catch(warn)}
                    >
                      <Trash2 />
                    </IconButton>
                    <IconButton
                      label={r.star ? "Remove bookmark" : "Bookmark"}
                      onClick={() => change(r, !r.star).catch(warn)}
                    >
                      <Bookmark
                        fill={r.star ? "currentColor" : "none"}
                        className={r.star ? "blue" : ""}
                      />
                    </IconButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <dialog
        ref={quickDialog}
        className="quickMenu"
        aria-label="Library file actions"
        onCancel={() => chooseQuick(null)}
      >
        {quick && (
          <>
            <header>
              <h2>{nameOf(quick.path)}</h2>
              <button onClick={dismissQuick}>Close</button>
            </header>
            <button
              onClick={() => {
                dismissQuick();
                void load(quick.path);
              }}
            >
              Open file
            </button>
            {libraryShareAction(quick.path) && (
              <a
                className="shareFile"
                href={libraryShareAction(quick.path)}
                onClick={dismissQuick}
              >
                <Share2 />
                Share file
              </a>
            )}
            <button
              onClick={() => {
                dismissQuick();
                change(quick, !quick.star).catch(warn);
              }}
            >
              {quick.star ? "Remove bookmark" : "Bookmark file"}
            </button>
            <button
              onClick={() => {
                dismissQuick();
                change(quick).catch(warn);
              }}
            >
              Remove from library
            </button>
          </>
        )}
      </dialog>
      {!!list.length && (
        <button className="phoneOnly mobileOpen floatingOpen" onClick={pick}>
          <FolderOpen />
          Open files
        </button>
      )}
    </main>
  );
}
const narrow = () => matchMedia("(max-width: 620px)").matches;
function App() {
  const { tabs, active, section, message } = useStore();
  const [palette, choosePalette] = useState(localStorage.theme || "system");
  const [systemDark, setSystemDark] = useState(
    matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [automatic, setAutomatic] = useState(
    localStorage.autoUpdates !== "off",
  );
  const [privateMode, setPrivate] = useState(isPrivate);
  const [dynamic, setDynamic] = useState(localStorage.dynamicColors === "on");
  const [confirmClear, askClear] = useState(false);
  const [pdfTools, showPdfTools] = useState(false);
  const dark = palette === "system" ? systemDark : palette !== "light";
  const preferences = useRef<HTMLDialogElement>(null);
  function appearance(value: string) {
    localStorage.theme = value;
    choosePalette(value);
  }
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const [collapsed, collapse] = useState(narrow),
    [drag, dragging] = useState(false);
  const app = useRef<HTMLDivElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  useSidebarSwipe(app, collapsed, collapse, narrow);
  const [release, setRelease] =
    useState<Awaited<ReturnType<typeof appRelease>>>(null);
  const [available, setAvailable] = useState<Update | null>(null);
  const [checking, setChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState("");
  async function checkUpdates(current: NonNullable<typeof release>) {
    setChecking(true);
    setUpdateStatus("Checking for updates…");
    try {
      const next = await findUpdate(current);
      setAvailable(next);
      setUpdateStatus(
        next ? `Version ${next.version} is available` : "Omnix is up to date",
      );
    } catch {
      setUpdateStatus("Couldn’t check for updates. Try again online.");
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    appRelease()
      .then((current) => {
        setRelease(current);
        if (current?.platform && localStorage.autoUpdates !== "off")
          void checkUpdates(current);
      })
      .catch(console.error);
  }, []);
  useEffect(() => {
    const query = matchMedia("(max-width: 620px)");
    const resize = () => collapse(query.matches);
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  function files(list: FileList) {
    for (const f of list)
      load("browser/" + f.lastModified + "-" + f.size + "/" + f.name, f);
  }
  useEffect(() => {
    // Remove the obsolete store for bundled sample files.
    localStorage.removeItem("examples");
    if (!desktop) return;
    refresh().catch(warn);
    const listener = getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      dragging(p.type === "enter" || p.type === "over");
      if (p.type === "drop") p.paths.forEach((path) => load(path));
    });
    return () => {
      listener.then((fn) => fn());
    };
  }, []);
  useEffect(() => {
    document
      .querySelector(".tab.current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    function key(e: KeyboardEvent) {
      const k = e.key.toLowerCase();
      if (k === "f11") {
        e.preventDefault();
        fullscreen().catch(warn);
        return;
      }
      if (!e.metaKey && !e.ctrlKey) return;
      if (["o", "w", "f", "b", "]", "[", "=", "+", "-", "0"].includes(k))
        e.preventDefault();
      if (k === "o") pick();
      if (k === "w" && active) close(active);
      if (k === "b") collapse((v) => !v);
      if (k === "f") document.getElementById("search")?.focus();
      if (k === "[" || k === "]") {
        const all = ["", ...tabs.map((t) => t.path)];
        set({
          active:
            all[
              (all.indexOf(active) + (k === "[" ? -1 : 1) + all.length) %
                all.length
            ],
        });
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [active, tabs]);
  return (
    <div
      ref={app}
      className={
        "app " +
        (dynamic ? "dynamic " : "") +
        (dark ? "dark " : "") +
        (palette === "black" ? "amoled " : "") +
        (collapsed ? "collapsed" : "")
      }
      onDragOver={(e) => {
        e.preventDefault();
        dragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) dragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragging(false);
        if (!desktop) files(e.dataTransfer.files);
      }}
    >
      {androidApp && dynamic && (
        <link rel="stylesheet" href="/_omnix/palette.css" />
      )}
      <input
        type="file"
        hidden
        multiple
        id="picker"
        onChange={(e) => {
          if (e.target.files) files(e.target.files);
          e.target.value = "";
        }}
      />
      {!collapsed && (
        <>
          <button
            className="scrim"
            aria-label="Close sidebar"
            onClick={() => collapse(true)}
          />
          <aside
            onClick={(e) => {
              if (
                narrow() &&
                (e.target as Element).closest("nav button, .open, .keys")
              )
                collapse(true);
            }}
          >
            <div className="brand">
              <img src="/omnix.svg" />
              Omnix
            </div>
            <button className="open" onClick={pick}>
              <FolderOpen />
              Open files<kbd>{mod} O</kbd>
            </button>
            <nav>
              {sections.map((s, i) => {
                const Icon = [Home, Clock3, Bookmark, ...icons][i];
                return (
                  <div key={s}>
                    {i === 3 && <h3>File types</h3>}
                    <button
                      className={!active && section === s ? "selected" : ""}
                      onClick={() => set({ active: "", section: s })}
                    >
                      <Icon />
                      {s}
                    </button>
                  </div>
                );
              })}
            </nav>
            {androidApp && (
              <a
                className="settingsLink cameraLink"
                href="/_omnix/camera"
                onClick={() => {
                  if (narrow()) collapse(true);
                }}
              >
                <Camera />
                Scan with camera
              </a>
            )}
            {!desktop && (
              <button
                className="settingsLink"
                onClick={() => {
                  showPdfTools(true);
                  if (narrow()) collapse(true);
                }}
              >
                <FileText />
                PDF tools
              </button>
            )}
            <button
              className="settingsLink"
              onClick={() => {
                askClear(false);
                preferences.current?.showModal();
              }}
            >
              <Settings />
              Settings
            </button>
            <button className="keys" onClick={() => help.current?.showModal()}>
              <Keyboard />
              Keyboard shortcuts
            </button>
            {release && (
              <div className="appUpdates">
                <span>Current version: {release.version}</span>
                {release.platform && (
                  <>
                    <span role="status">{updateStatus}</span>
                    {available &&
                      (release.platform === "android" ? (
                        <a href={`/_omnix/update/${available.tag}`}>
                          Update now
                        </a>
                      ) : (
                        <button
                          onClick={() => openMacUpdate(available).catch(warn)}
                        >
                          Download update
                        </button>
                      ))}
                    <button
                      disabled={checking}
                      onClick={() => void checkUpdates(release)}
                    >
                      Check for updates
                    </button>
                  </>
                )}
              </div>
            )}
            <footer>
              <ShieldCheck />
              Offline viewer
            </footer>
          </aside>
        </>
      )}
      <section className="workspace">
        <div className={"bar" + (!active ? " browsing" : "")}>
          <IconButton
            label="Toggle sidebar"
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft className="wideOnly" />
            <Menu className="phoneOnly" />
          </IconButton>
          {!active && (
            <div className="phoneOnly wordmark">
              <img src="/omnix.svg" alt="" />
              Omnix
            </div>
          )}
          <div className={"tabs" + (!tabs.length ? " wideOnly" : "")}>
            {["", ...tabs.map((t) => t.path)].map((p) => (
              <div key={p} className={"tab " + (p === active ? "current" : "")}>
                <button onClick={() => set({ active: p })}>
                  {p ? <FileIcon path={p} /> : <Home />}
                  <span>{p ? nameOf(p) : section}</span>
                </button>
                {p && (
                  <IconButton label="Close tab" onClick={() => close(p)}>
                    <X />
                  </IconButton>
                )}
              </div>
            ))}
            <IconButton label="Open files" onClick={pick}>
              <Plus />
            </IconButton>
          </div>
          {collapsed && available && (
            <IconButton
              label={`Update available: ${available.version}`}
              onClick={() => collapse(false)}
            >
              <Download className="blue" />
            </IconButton>
          )}
          <IconButton
            label={dark ? "Light mode" : "Dark mode"}
            onClick={() => {
              appearance(dark ? "light" : "dark");
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </IconButton>
          <IconButton
            label="Fullscreen"
            onClick={() => fullscreen().catch(warn)}
          >
            <Maximize />
          </IconButton>
        </div>
        {!active && <Library key={section} />}
        {tabs.map((tab) => (
          <Viewer key={tab.path} tab={tab} active={active === tab.path} />
        ))}
      </section>
      {message && (
        <button className="toast" onClick={() => set({ message: "" })}>
          {message}
          <X />
        </button>
      )}
      {drag && <div className="overlay">Drop to open in Omnix</div>}
      {pdfTools && <PdfTools close={() => showPdfTools(false)} />}
      <dialog className="preferences" ref={preferences} aria-label="Settings">
        <header>
          <h2>Settings</h2>
          <IconButton
            label="Close settings"
            onClick={() => preferences.current?.close()}
          >
            <X />
          </IconButton>
        </header>
        <label>
          Appearance
          <select value={palette} onChange={(e) => appearance(e.target.value)}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="black">AMOLED black</option>
          </select>
        </label>
        {androidApp && (
          <label>
            Android accent colour (Android 12+)
            <input
              type="checkbox"
              checked={dynamic}
              onChange={(e) => {
                setDynamic(e.target.checked);
                localStorage.dynamicColors = e.target.checked ? "on" : "off";
              }}
            />
          </label>
        )}
        <label>
          Check for updates on startup
          <input
            type="checkbox"
            checked={automatic}
            onChange={(e) => {
              setAutomatic(e.target.checked);
              localStorage.autoUpdates = e.target.checked ? "on" : "off";
            }}
          />
        </label>
        {!desktop && (
          <>
            <label>
              Private reading
              <input
                type="checkbox"
                checked={privateMode}
                onChange={(e) => {
                  privateReading(e.target.checked);
                  setPrivate(e.target.checked);
                }}
              />
            </label>
            <p>
              Switching modes closes open tabs. Private reading does not save
              files or reading positions.
            </p>
            <button
              onClick={() => {
                if (!confirmClear) askClear(true);
                else
                  clearLibrary()
                    .then(() => {
                      askClear(false);
                      preferences.current?.close();
                    })
                    .catch(warn);
              }}
            >
              {confirmClear
                ? "Confirm: clear library and close tabs"
                : "Clear library and reading history"}
            </button>
          </>
        )}
      </dialog>
      <dialog ref={help}>
        <header>
          <h2>Keyboard shortcuts</h2>
          <IconButton label="Close" onClick={() => help.current?.close()}>
            <X />
          </IconButton>
        </header>
        {shortcuts.map(([label, key]) => (
          <div className="shortcut" key={key}>
            {label}
            <kbd>
              {key === "F11" ? "" : mod} {key}
            </kbd>
          </div>
        ))}
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
