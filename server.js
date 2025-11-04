import express from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import cors from "cors";
import pdf from "pdf-parse";
import dotenv from "dotenv";
import { generateTags } from "./modelService.js";

dotenv.config();

const app = express();
const upload = multer({ dest: "uploads/" });
app.use(cors());
app.use(express.static("public"));

// ------------------------------------------------------------
// 1️⃣  Extract text (only PDF for now)
// ------------------------------------------------------------
async function extractText(filePath, mimetype) {
  if (mimetype === "application/pdf") {
    const data = await pdf(fs.readFileSync(filePath));
    return data.text;
  } else {
    return "";
  }
}

// ------------------------------------------------------------
// 2️⃣  Helper: clean, normalize, and deduplicate tags
// ------------------------------------------------------------
function cleanAndNormalizeTags(tags) {
  const seen = new Set();
  const clean = [];

  tags.forEach((tag) => {
    const t = tag.trim();

    if (
      !t ||
      t.length < 2 ||
      t.match(/\b\d{3,}\b/) || // long numbers
      t.match(/invoice\s+(no|number)/i) || // invoice number/no, but not "invoice" alone
      t.match(/voucher\s+(no|number)/i) || // voucher number/no, but not "voucher" alone
      t.match(/gst\s+(no|number|id)/i) || // GST number/id, but not "gst" alone
      t.match(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/) || // dates
      t.match(/^amount$/i) || // standalone "amount" but not "amounts"
      t.match(/rs\.?/i) ||
      t.match(/₹/) ||
      t.match(/tax\s+(id|number)/i) || // tax id/number, but not "tax" alone
      t.match(/^date$/i) // standalone "date" but not "dates" or date ranges
    ) {
      return;
    }

    const normalized = t
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .trim();

    if (!seen.has(normalized)) {
      seen.add(normalized);
      clean.push(normalized);
    }
  });

  return clean;
}

// ------------------------------------------------------------
// 3️⃣  Upload endpoint — file -> extract text -> generate tags
// ------------------------------------------------------------
app.post("/api/upload", (req, res, next) => {
  upload.single("file")(req, res, (err) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ 
          error: "File too large. Please upload a smaller file." 
        });
      }
      return res.status(400).json({ 
        error: `Upload error: ${err.message}` 
      });
    }
    next();
  });
}, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ 
      error: "No file uploaded. Please select a file to upload." 
    });
  }

  const { path: filePath, mimetype, originalname } = req.file;

  try {
    console.log(`Processing file: ${originalname}, type: ${mimetype}, size: ${req.file.size} bytes`);

    if (mimetype !== "application/pdf") {
      return res.status(400).json({ 
        error: "Only PDF files are currently supported." 
      });
    }

    const text = await extractText(filePath, mimetype);
    console.log(`Extracted text length: ${text ? text.length : 0} characters`);

    if (!text || text.trim().length < 10) {
      return res.status(400).json({ 
        error: "Could not extract readable text from the document. Please ensure the file contains text content." 
      });
    }

    // --- improved tagging prompt ---
    const prompt = `
You are an intelligent document tagging assistant.
From the given text, extract 5–10 short, meaningful tags that describe:
- Document type (e.g., Invoice, Receipt, Bill, Statement, Contract)
- Real-world entities, organizations, services, industries, or locations
- Key business activities or service categories

Ignore administrative or numeric data such as:
- invoice numbers
- voucher or GST numbers
- dates
- amounts
- tax information

Return only a valid JSON array of objects like this:
[
  {"tag": "Invoice", "confidence": 0.95},
  {"tag": "PEST CONTROL COMPANY", "confidence": 0.92},
  {"tag": "Delhi", "confidence": 0.88},
  {"tag": "pest control", "confidence": 0.95}
]

Text:
"""${text.slice(0, 4000)}"""
`;

    // --- Use configured model provider (Ollama / Groq / OpenAI) ---
    let outputText = await generateTags(prompt);

    // --- Try parsing JSON safely ---
    let tags = [];
    try {
      const jsonMatch = outputText.match(/\[.*\]/s);
      tags = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
    } catch {
      console.warn("Model returned invalid JSON, fallback parsing...");
      const fallback = outputText
        .replace(/[^a-zA-Z0-9, ]/g, "")
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length > 2);
      tags = fallback.map((t) => ({ tag: t, confidence: 0.5 }));
    }

    // --- Filter and clean ---
    const highConfidence = tags.filter((t) => t.confidence >= 0.7).map((t) => t.tag);
    const cleanTags = cleanAndNormalizeTags(highConfidence);

    res.json({
      filename: originalname,
      provider: process.env.MODEL_PROVIDER,
      tags: cleanTags,
    });
  } catch (err) {
    console.error("Error:", err.message);
    console.error("Stack trace:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
});

// ------------------------------------------------------------
app.listen(3000, () => {
  console.log(`Server running on http://localhost:3000`);
  console.log(`Using model provider: ${process.env.MODEL_PROVIDER}`);
});