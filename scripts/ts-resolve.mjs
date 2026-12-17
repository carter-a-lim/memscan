/**
 * Node's loader wants an extension; the film's own imports do not use one.
 *
 * `motion.ts` imports `./frame` and `./pan` the way the bundler allows, so a
 * harness that imports the film directly has to resolve those to `.ts`. This is a
 * resolve hook, nothing more: it only touches relative specifiers that carry no
 * extension, and it falls through untouched for everything else.
 */
export async function resolve(specifier, context, next) {
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[cm]?[jt]s$/.test(specifier)) {
    try {
      return await next(`${specifier}.ts`, context);
    } catch {
      /* fall through to the original specifier */
    }
  }
  return next(specifier, context);
}
