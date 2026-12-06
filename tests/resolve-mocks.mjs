const MOCKS = {
  "@minecraft/server": new URL("./mocks/server/index.js", import.meta.url).href,
  "@minecraft/server-ui": new URL("./mocks/server-ui/index.js", import.meta.url).href,
};
export async function resolve(specifier, context, next) {
  if (MOCKS[specifier]) return { url: MOCKS[specifier], shortCircuit: true, format: "module" };
  return next(specifier, context);
}
