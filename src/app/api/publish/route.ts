import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";

const DATA_DIR = path.join(process.cwd(), "data", "pages");
const INDEX_FILE = path.join(process.cwd(), "data", "pages.json");

export interface PageMeta {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function readIndex(): Promise<PageMeta[]> {
  try {
    const data = await fs.readFile(INDEX_FILE, "utf-8");
    return JSON.parse(data);
  } catch {
    return [];
  }
}

async function writeIndex(pages: PageMeta[]) {
  await fs.writeFile(INDEX_FILE, JSON.stringify(pages, null, 2));
}

function extractTitle(html: string): string {
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch) return titleMatch[1].trim();
  const h1Match = html.match(/<h1[^>]*>([^<]+)/i);
  if (h1Match) return h1Match[1].trim();
  return "Untitled Page";
}

// POST — publish a page
export async function POST(req: Request) {
  const { html, id: existingId } = await req.json();

  if (!html) {
    return Response.json({ error: "html is required" }, { status: 400 });
  }

  await ensureDataDir();

  const id = existingId || crypto.randomUUID().slice(0, 8);
  const title = extractTitle(html);
  const now = new Date().toISOString();

  // Save HTML file
  await fs.writeFile(path.join(DATA_DIR, `${id}.html`), html);

  // Update index
  const pages = await readIndex();
  const existingIdx = pages.findIndex((p) => p.id === id);
  const meta: PageMeta = {
    id,
    title,
    createdAt: existingIdx >= 0 ? pages[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    pages[existingIdx] = meta;
  } else {
    pages.unshift(meta);
  }

  await writeIndex(pages);

  return Response.json({ id, title, url: `/published/${id}` });
}

// GET — list all published pages
export async function GET() {
  const pages = await readIndex();
  return Response.json({ pages });
}
