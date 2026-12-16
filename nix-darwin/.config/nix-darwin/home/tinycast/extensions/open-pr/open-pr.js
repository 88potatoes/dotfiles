const React = require("react");
const { Action, ActionPanel, Clipboard, closeMainWindow, Icon, List, LocalStorage, open } = require("@raycast/api");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const REPOS_FILE = path.join(os.homedir(), ".work-contexts", "repos.json");
const RECENT_KEY = "recent-repos";
const h = React.createElement;

function prNumberFrom(text) {
  return (text || "").match(/^\s*#?(\d+)\b/)?.[1];
}

function readRepos() {
  try {
    return JSON.parse(fs.readFileSync(REPOS_FILE, "utf8"));
  } catch {
    return [];
  }
}

async function recentRepos() {
  try {
    return JSON.parse((await LocalStorage.getItem(RECENT_KEY)) || "[]");
  } catch {
    return [];
  }
}

function byRecentUse(repos, recent) {
  const rank = (repo) => {
    const i = recent.indexOf(repo);
    return i === -1 ? Infinity : i;
  };
  return [...repos].sort((a, b) => rank(a) - rank(b));
}

async function openPr({ repo, number, recent }) {
  await LocalStorage.setItem(RECENT_KEY, JSON.stringify([repo, ...recent.filter((r) => r !== repo)]));
  await open(`https://github.com/${repo}/pull/${number}`);
  await closeMainWindow();
}

module.exports = function OpenPr() {
  const [state, setState] = React.useState({ loading: true, number: undefined, repos: [], recent: [] });

  React.useEffect(() => {
    (async () => {
      const [text, recent] = await Promise.all([Clipboard.readText(), recentRepos()]);
      setState({ loading: false, number: prNumberFrom(text), repos: byRecentUse(readRepos(), recent), recent });
    })();
  }, []);

  const { loading, number, repos, recent } = state;

  if (!loading && !number) {
    return h(List, null, h(List.EmptyView, { icon: Icon.XMarkCircle, title: "No PR number in the clipboard", description: "Copy 123 or #123 first" }));
  }
  if (!loading && repos.length === 0) {
    return h(List, null, h(List.EmptyView, { icon: Icon.XMarkCircle, title: "No repos found", description: REPOS_FILE }));
  }

  return h(
    List,
    { isLoading: loading, navigationTitle: number ? `Open PR #${number}` : "Open PR", searchBarPlaceholder: "Pick a repo" },
    repos.map((repo) =>
      h(List.Item, {
        key: repo,
        icon: Icon.Code,
        title: repo.split("/")[1],
        subtitle: repo.split("/")[0],
        accessories: [{ text: `#${number}` }],
        actions: h(
          ActionPanel,
          null,
          h(Action, { title: `Open PR #${number}`, icon: Icon.Globe, onAction: () => openPr({ repo, number, recent }) }),
          h(Action.CopyToClipboard, { title: "Copy PR URL", content: `https://github.com/${repo}/pull/${number}` })
        ),
      })
    )
  );
};
