import { GoogleGenAI } from "@google/genai";

export const maxDuration = 120;

interface ImagePrompt {
  id: string;
  prompt: string;
}

interface ImageResult {
  id: string;
  dataUrl: string | null;
}

export async function POST(req: Request) {
  const { prompts } = (await req.json()) as { prompts: ImagePrompt[] };

  if (!Array.isArray(prompts) || prompts.length === 0) {
    return Response.json(
      { error: "prompts array is required" },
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

  const ai = new GoogleGenAI({ apiKey });

  const results = await Promise.allSettled(
    prompts.map(async ({ id, prompt }): Promise<ImageResult> => {
      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-image-preview",
        contents: prompt,
        config: {
          responseModalities: ["IMAGE"],
        },
      });

      const part = response.candidates?.[0]?.content?.parts?.find(
        (p) => p.inlineData
      );

      if (!part?.inlineData?.data || !part.inlineData.mimeType) {
        throw new Error("No image data in response");
      }

      return {
        id,
        dataUrl: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
      };
    })
  );

  const images: ImageResult[] = results.map((result, i) => {
    if (result.status === "fulfilled") {
      return result.value;
    }
    console.error(
      `Image generation failed for "${prompts[i].prompt}":`,
      result.reason
    );
    return { id: prompts[i].id, dataUrl: null };
  });

  return Response.json({ images });
}
