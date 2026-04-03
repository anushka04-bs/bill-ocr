const express = require("express")
const multer = require("multer")
const cors = require("cors")
const Tesseract = require("tesseract.js")
const pool = require("./db")

const app = express()
app.use(cors())
app.use(express.json())

const upload = multer({ dest: "uploads/" })

function extractData(text) {
  // Split into lines and find the EXACT total line
  const lines = text.split("\n").map(l => l.trim())
  
  // Find line that has TOTAL but NOT subtotal/sub total
  const totalLine = lines.find(l => 
    /TOTAL/i.test(l) && !/sub\s*total/i.test(l)
  )
  
  console.log("TOTAL LINE:", totalLine)
  
  // Extract number from that line
  const totalLineMatch = totalLine ? totalLine.match(/([\d,]+\.\d{1,2})/) : null

  // fallback — all Rs. amounts, take largest
  const allRs = [...text.matchAll(/Rs\.?\s?([\d,]+\.?\d{0,2})/gi)]
  const rsAmounts = allRs
    .map(m => parseFloat(m[1].replace(/,/g, "")))
    .filter(n => n > 1 && n < 99999)

  const amount = totalLineMatch
    ? parseFloat(totalLineMatch[1].replace(/,/g, ""))
    : rsAmounts.length ? Math.max(...rsAmounts) : null

  const dateMatch = text.match(/\d{1,2}[\/\.\-]\d{1,2}[\/\.\-]\d{2,4}/)

  const allLines = text.split("\n").map(l => l.trim()).filter(l => l.length > 3)
  const junkWords = ["tax", "invoice", "bill", "supply", "cash", "memo", "gst", "pan", "tel", "gstin"]
  const vendor = allLines
    .find(l => !junkWords.some(j => l.toLowerCase().includes(j)))
    ?.replace(/^[\]\[|{}:;\s]+|[\]\[|{}:;\s]+$/g, "")
    .trim() || "Unknown"

  const lower = text.toLowerCase()
  let category = "Other"
  if (lower.includes("food") || lower.includes("restaurant") || lower.includes("cafe") || lower.includes("swiggy") || lower.includes("zomato")) category = "Food"
  else if (lower.includes("uber") || lower.includes("ola") || lower.includes("petrol") || lower.includes("fuel")) category = "Travel"
  else if (lower.includes("amazon") || lower.includes("flipkart") || lower.includes("mall")) category = "Shopping"
  else if (lower.includes("hospital") || lower.includes("pharmacy") || lower.includes("medical")) category = "Medical"

  return { amount, date: dateMatch ? dateMatch[0] : null, vendor, category }
}

app.post("/upload", upload.single("file"), async (req, res) => {
  try {
    const imagePath = req.file.path
    console.log("Running OCR... please wait")
    const result = await Tesseract.recognize(imagePath, "eng")
    const rawText = result.data.text
    console.log("OCR Raw Text:\n", rawText)

    const extracted = extractData(rawText)
    console.log("Extracted:", extracted)

    const query = `
      INSERT INTO expenses (amount, date, category, image_path, extracted_data, raw_text)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `
    const values = [
      extracted.amount,
      extracted.date,
      extracted.category,
      imagePath,
      JSON.stringify(extracted),
      rawText,
    ]

    const dbResult = await pool.query(query, values)
    res.json({
      message: "Receipt processed successfully",
      extracted: extracted,
      saved: dbResult.rows[0],
    })
  } catch (err) {
    console.error("Error:", err.message)
    res.status(500).json({ error: err.message })
  }
})

app.get("/expenses", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM expenses ORDER BY created_at DESC")
    res.json(result.rows)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.get("/analytics", async (req, res) => {
  try {
    const total = await pool.query("SELECT SUM(amount) as total FROM expenses")
    const byCategory = await pool.query(`
      SELECT category, SUM(amount) as total
      FROM expenses GROUP BY category ORDER BY total DESC
    `)
    const byMonth = await pool.query(`
      SELECT TO_CHAR(created_at, 'Month YYYY') as month, SUM(amount) as total
      FROM expenses GROUP BY month ORDER BY MIN(created_at) DESC
    `)
    const byVendor = await pool.query(`
      SELECT extracted_data->>'vendor' as vendor, SUM(amount) as total
      FROM expenses GROUP BY extracted_data->>'vendor' ORDER BY total DESC
    `)
    res.json({
      totalSpent: total.rows[0].total,
      byCategory: byCategory.rows,
      byMonth: byMonth.rows,
      byVendor: byVendor.rows,
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.listen(3001, () => {
  console.log("Server running on http://localhost:3001")
})