import { promises as fs } from "fs";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data", "pages");

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Sanitize ID to prevent path traversal
  const safeId = id.replace(/[^a-zA-Z0-9-]/g, "");
  const filePath = path.join(DATA_DIR, `${safeId}.html`);

  try {
    const html = await fs.readFile(filePath, "utf-8");
    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  } catch {
    return Response.json({ error: "Page not found" }, { status: 404 });
  }
}
