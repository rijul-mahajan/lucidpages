import { type PageRequest, type PanelAction } from "../core/actions";
import {
  convertedKeys,
  LEGACY_KEYS,
  migrateLegacy,
  setAside,
  type LegacyStorage,
} from "../core/migrate";

// API keys and history live in storage.local; keep content scripts out of it.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "page",
      title: "Summarize this page",
      contexts: ["page", "selection"],
    });
    chrome.contextMenus.create({
      id: "selection",
      title: "Summarize selection",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "explain",
      title: "Explain selection",
      contexts: ["selection"],
    });
  });

  const stored = await chrome.storage.local.get<LegacyStorage>();
  const { kept, moved } = setAside({ ...stored }, previousVersion);
  if (moved.length) {
    await chrome.storage.local.set(kept);
    await chrome.storage.local.remove(moved);
  }
  // What couldn't be converted stays behind, so our own data says whether this was already done.
  const current = await chrome.storage.local.get("settings");
  if (!current.settings && LEGACY_KEYS.some((key) => key in stored)) {
    const { local, controls } = migrateLegacy(stored);
    await chrome.storage.sync.set({ controls });
    await chrome.storage.local.set(local);
    await chrome.storage.local.remove(convertedKeys(stored));
  }
  if (reason === "install") await chrome.tabs.create({ url: "src/welcome/index.html" });
});

function openPanel(
  tab: chrome.tabs.Tab | undefined,
  { selection, explain }: Pick<PanelAction, "selection" | "explain">,
) {
  if (!tab?.id) return;
  // Must run before any await, or Chrome no longer sees the user's click.
  void chrome.sidePanel.open({ windowId: tab.windowId });
  const action: PanelAction = {
    windowId: tab.windowId,
    tabId: tab.id,
    at: Date.now(),
    selection,
    explain,
  };
  void chrome.storage.session.set({ action });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const selection = info.menuItemId === "page" ? undefined : info.selectionText;
  const explain = info.menuItemId === "explain" ? { context: "" } : undefined;
  openPanel(tab, { selection, explain });
});

chrome.runtime.onMessage.addListener((message: PageRequest, sender) => {
  if (message.type === "lucidpages:open") openPanel(sender.tab, message);
});
