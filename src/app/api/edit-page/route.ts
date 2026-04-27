import { GoogleGenAI } from "@google/genai";

export const maxDuration = 120;

const EDIT_SYSTEM_PROMPT = `You are an expert frontend developer editing an existing landing page. You will receive the current HTML of the page and an instruction describing what to change.

NOTE: All existing images have their base64 data replaced with "IMG_PLACEHOLDER_N" tokens to save space. In your output, keep those same tokens exactly as-is for images you are NOT changing — they will be restored automatically. For NEW images or images the user wants changed, use the placeholder format below.

## RULES
1. Return ONLY the complete modified HTML document. No markdown, no code fences, no explanation.
2. ONLY modify what the user asks for. Keep everything else EXACTLY as-is — don't restyle, restructure, or rewrite unrelated sections.
3. For existing images you are NOT changing: keep the src="IMG_PLACEHOLDER_N" token exactly as-is.
4. If the user asks for NEW images, use the placeholder format with data-img-prompt:
   <img data-img-prompt="DETAILED DESCRIPTION" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23374151'/%3E%3Ctext x='400' y='300' text-anchor='middle' fill='%239CA3AF' font-size='16'%3ELoading...%3C/text%3E%3C/svg%3E" alt="..." />
   Write DETAILED, SPECIFIC data-img-prompt values for AI image generation.
5. If the user wants to CHANGE existing images, update the data-img-prompt value AND set the src to the SVG placeholder above (NOT the IMG_PLACEHOLDER token) so new images get generated.
6. Maintain the existing tech stack (Tailwind CDN, Google Fonts, AOS.js).
7. The output must be a complete, valid HTML document starting with <!DOCTYPE html> and ending with </body></html>.
8. Keep the same overall design language, color palette, and fonts unless the user explicitly asks to change them.
9. Do NOT remove or break existing animations, interactions, or responsive behavior unless asked.`;

// Strip base64 image data from HTML and replace with tokens.
// Returns stripped HTML + a map to restore tokens later.
function stripBase64Images(html: string): {
  strippedHtml: string;
  imageMap: Map<string, string>;
} {
  const imageMap = new Map<string, string>();
  let counter = 0;

  const strippedHtml = html.replace(
    /src="(data:image\/(?:png|jpeg|jpg|webp|gif)[^"]+)"/g,
    (_match, dataUrl: string) => {
      const token = `IMG_PLACEHOLDER_${counter++}`;
      imageMap.set(token, dataUrl);
      return `src="${token}"`;
    }
  );

  return { strippedHtml, imageMap };
}

// Restore tokens back to original base64 data URLs
function restoreBase64Images(html: string, imageMap: Map<string, string>): string {
  let result = html;
  for (const [token, dataUrl] of imageMap) {
    result = result.replaceAll(`src="${token}"`, `src="${dataUrl}"`);
  }
  return result;
}

export async function POST(req: Request) {
  const { html, instruction } = await req.json();

  if (!html || !instruction) {
    return Response.json(
      { error: "html and instruction are required" },
      { status: 400 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "GEMINI_API_KEY not configured" },
      { status: 500 }
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    // Strip base64 images to massively reduce token count
    const { strippedHtml, imageMap } = stripBase64Images(html);

    const response = await ai.models.generateContentStream({
      model: "gemini-3.1-pro-preview",
      contents: `Here is the current HTML of the page:\n\n${strippedHtml}\n\n---\n\nUser instruction: ${instruction}`,
      config: {
        systemInstruction: EDIT_SYSTEM_PROMPT,
        temperature: 0.7,
        maxOutputTokens: 65536,
        topP: 0.95,
        topK: 40,
        thinkingConfig: {
          thinkingBudget: 2048,
        },
      },
    });

    // Collect full response, then restore image tokens before sending
    let fullResponse = "";
    for await (const chunk of response) {
      const text = chunk.text;
      if (text) {
        fullResponse += text;
      }
    }

    // Restore base64 images from tokens
    const restoredHtml = restoreBase64Images(fullResponse, imageMap);

    return new Response(restoredHtml, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  } catch (error) {
    console.error("Edit API error:", error);
    const message =
      error instanceof Error ? error.message : "Edit failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
