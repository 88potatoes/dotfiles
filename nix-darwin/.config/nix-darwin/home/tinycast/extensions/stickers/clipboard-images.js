const React = require("react");
const { Action, ActionPanel, Grid, Icon } = require("@raycast/api");
const { historyImages, saveStickerFromFile } = require("./save-sticker");

const h = React.createElement;

function ClipboardImages({ onSave } = {}) {
  const [images, setImages] = React.useState(null);

  React.useEffect(() => {
    historyImages(100).then(setImages);
  }, []);

  return h(
    Grid,
    { columns: 5, aspectRatio: "1", isLoading: images === null, searchBarPlaceholder: "Clipboard images…" },
    h(Grid.EmptyView, { title: "No images in clipboard history" }),
    (images || []).map((imagePath, index) =>
      h(Grid.Item, {
        key: imagePath,
        title: index === 0 ? "Latest" : "",
        content: { source: imagePath },
        actions: h(
          ActionPanel,
          null,
          h(Action, {
            icon: Icon.Plus,
            title: "Save to Stickers",
            shortcut: { modifiers: ["cmd"], key: "s" },
            onAction: async () => {
              if (await saveStickerFromFile(imagePath)) onSave?.();
            },
          }),
          h(Action.ShowInFinder, { path: imagePath })
        ),
      })
    )
  );
}

module.exports = ClipboardImages;
module.exports.default = ClipboardImages;
