import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function test() {
  try {
    const response = await ai.models.generateImages({
      model: "imagen-4.0-fast-generate-001",
      prompt: "a cat"
    });
    console.log("Success!", response);
  } catch (e) {
    console.error("Error:", e.message);
  }
}
test();
