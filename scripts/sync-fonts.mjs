import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const from = join(root, "node_modules", "@fontsource", "chakra-petch", "files");
const to = join(root, "public", "fonts");

await mkdir(to, { recursive: true });

for (const weight of [500, 700]) {
  await copyFile(
    join(from, `chakra-petch-latin-${weight}-normal.woff2`),
    join(to, `chakra-petch-latin-${weight}-normal.woff2`)
  );
}

console.log("fonts: chakra-petch 500 + 700 copied to public/fonts");
