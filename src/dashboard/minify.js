// Shrinks the page's scripts before they are compressed and kept
// (staticAssets.js): comments and spacing go, names inside each file get
// shorter. Each file stays its own module, with the same imports and exports,
// so nothing is built or bundled and the files in public/ stay as written.
//
// Done once per file when the dashboard starts, by esbuild. If esbuild can't
// be loaded or refuses a file, that file is sent as it is.

const OPTIONS = { minify: true, format: "esm", target: "es2022", legalComments: "none", charset: "utf8" };

// Returns minify(text, name) → the smaller text, or the same text when it
// can't be made smaller. `load` replaces esbuild in tests.
export function scriptMinifier({ logger = null, load = () => import("esbuild") } = {}) {
  let esbuild = null;
  const ready = () => {
    esbuild ??= Promise.resolve()
      .then(load)
      .catch((error) => {
        logger?.warn("Couldn't load esbuild: the site's scripts are sent as written", { error });
        return null;
      });
    return esbuild;
  };
  return async function minify(text, name = "script") {
    const tool = await ready();
    if (!tool) {
      return text;
    }
    try {
      const { code } = await tool.transform(text, OPTIONS);
      return typeof code === "string" && code.length > 0 && code.length < text.length ? code : text;
    } catch (error) {
      logger?.warn("Couldn't shrink a script: it is sent as written", { name, error });
      return text;
    }
  };
}
