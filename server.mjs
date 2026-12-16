import { readFile } from "node:fs/promises";
import { classify } from "./mock-ai.mjs";
import { createApp } from "./app.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));

createApp({ classify, html }).listen(Number(process.env.PORT || 3000), "127.0.0.1");
