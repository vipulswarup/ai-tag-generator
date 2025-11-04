import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

const provider = process.env.MODEL_PROVIDER || "ollama";
const model = process.env.MODEL_NAME || "phi3:mini";

export async function generateTags(prompt) {
  try {
    // --- OLLAMA LOCAL ---
    if (provider === "ollama") {
      const response = await axios.post("http://localhost:11434/api/generate", {
        model,
        prompt,
        stream: false,
      });
      return response.data?.response || response.data;
    }

    // --- OPENAI ---
    if (provider === "openai") {
      const apiKey = process.env.OPENAI_API_KEY;
      const modelName = process.env.OPENAI_MODEL || "gpt-4o-mini";

      const response = await axios.post(
        "https://api.openai.com/v1/chat/completions",
        {
          model: modelName,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.4,
        },
        {
          headers: { Authorization: `Bearer ${apiKey}` },
        }
      );
      return response.data.choices[0].message.content;
    }

    // --- GROQ ---
    // --- GROQ ---
// --- GROQ ---
if (provider === "groq") {
    const apiKey = process.env.GROQ_API_KEY;
    const modelName = process.env.GROQ_MODEL || "llama3-8b-8192";
  
    // Sanitize the prompt — normalize quotes and dashes, but preserve most characters
    const safePrompt = prompt
      .replace(/[""]/g, '"')
      .replace(/['']/g, "'")
      .replace(/[–—]/g, "-")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ""); // remove only control characters, preserve printable non-ASCII
  
    // Extract text content between triple quotes to check if it's empty
    const textMatch = safePrompt.match(/"""(.*?)"""/s);
    const extractedText = textMatch ? textMatch[1].trim() : "";
    
    // Avoid sending an empty text body to Groq (which returns 400)
    if (!extractedText || extractedText.length < 10) {
      throw new Error("Document text is empty or too short to analyze. Please upload a document with readable text content.");
    }
  
    const message = safePrompt;
  
    try {
      const response = await axios.post(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          model: modelName,
          messages: [
            {
              role: "system",
              content:
                "You are a precise tagging assistant. Respond ONLY with JSON arrays of {tag, confidence}.",
            },
            { role: "user", content: message },
          ],
          temperature: 0.3,
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
        }
      );
  
      if (!response.data?.choices?.length)
        throw new Error("No response from Groq model.");
  
      return response.data.choices[0].message.content;
    } catch (axiosError) {
      if (axiosError.response?.data?.error) {
        const groqError = axiosError.response.data.error;
        console.error("Groq API error:", JSON.stringify(groqError, null, 2));
        throw new Error(`Groq API error: ${groqError.message || JSON.stringify(groqError)}`);
      }
      throw axiosError;
    }
  }

    throw new Error(`Unknown MODEL_PROVIDER: ${provider}`);
  } catch (err) {
    console.error("Error in generateTags:", err.message);
    throw err;
  }
}