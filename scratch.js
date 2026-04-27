import { GoogleGenAI } from "@google/genai";
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
async function run() {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-image-preview",
      contents: "A cute cat",
      config: {
        responseModalities: ["IMAGE"],
      },
    });
    console.log(JSON.stringify(response.candidates[0].content.parts, null, 2));
  } catch (e) {
    console.error(e);
  }
}
run();
