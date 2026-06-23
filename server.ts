import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

const app = express();
const PORT = 3000;

// Enable JSON bodies with limit matching base64 smile photo uploads
app.use(express.json({ limit: "10mb" }));

// Initialize Google Gen AI client with developer telemetry header matching specifications
let aiClient: GoogleGenAI | null = null;
const API_KEY = process.env.GEMINI_API_KEY;

if (API_KEY && API_KEY !== "MY_GEMINI_API_KEY") {
  try {
    aiClient = new GoogleGenAI({
      apiKey: API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    console.log("✓ Google Gen AI Client initialized successfully for server-side processing.");
  } catch (err) {
    console.error("Failed to initialize Google Gen AI Client:", err);
  }
} else {
  console.warn("⚠ GEMINI_API_KEY is not defined or using placeholder. Running in premium fallback mode.");
}

// Helper to strip markdown formatting wrappers from JSON.
function cleanJsonString(str: string): string {
  let cleaned = str.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-zA-Z]*/, "");
    cleaned = cleaned.replace(/```$/, "");
  }
  return cleaned.trim();
}

// Helper to safely call Gemini with automatic fallback on error, and dynamic temporary disabling of aiClient upon 403 API keys
async function safeGenerateContent(params: any): Promise<any> {
  if (!aiClient) return null;
  try {
    const response = await aiClient.models.generateContent(params);
    return response;
  } catch (err: any) {
    const errMsg = err.message || "";
    console.warn("⚠ Gemini client error (seamlessly falling back):", errMsg);
    if (errMsg.includes("403") || errMsg.includes("permission") || errMsg.includes("denied") || errMsg.includes("access") || errMsg.includes("project has been denied")) {
      console.log("Permanently disabling aiClient because the API key is unauthorized/denied access.");
      aiClient = null;
    }
    return null;
  }
}

// REST APIs

// 1. AI Dental Symptom Checker
app.post("/api/symptoms/check", async (req, res) => {
  try {
    const { age, gender, symptoms, severity, additionalNotes } = req.body;
    
    if (!symptoms || !Array.isArray(symptoms) || symptoms.length === 0) {
      return res.status(400).json({ error: "At least one clinical symptom must be selected." });
    }

    const prompt = `Analyze the dental symptoms for a patient:
Age: ${age}
Gender: ${gender}
Symptoms: ${symptoms.join(", ")}
Reported Severity: ${severity}
Additional Patient Notes: ${additionalNotes || "None"}

Evaluate and output a strict JSON formatted result conforming to this Schema:
{
  "possibleCauses": ["list possible clinical causes"],
  "urgencyLevel": "Low" | "Moderate" | "High" | "Emergency",
  "recommendedTreatment": "one-sentence professional summary",
  "nextSteps": ["detailed steps for the patient to follow near-term"]
}
Do not return any markdown markup outside the JSON. Return valid executable single-line JSON.`;

    let runFallback = !aiClient;
    if (aiClient) {
      const response = await safeGenerateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              possibleCauses: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              urgencyLevel: {
                type: Type.STRING,
                description: "Low, Moderate, High, or Emergency urgency level",
              },
              recommendedTreatment: {
                type: Type.STRING,
              },
              nextSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ["possibleCauses", "urgencyLevel", "recommendedTreatment", "nextSteps"],
          },
        },
      });

      if (response) {
        try {
          const responseText = response.text ? response.text.trim() : "";
          const parsed = JSON.parse(cleanJsonString(responseText));
          return res.json(parsed);
        } catch (parseError) {
          console.warn("⚠ symptoms check response JSON parse failure, triggering clinical simulation:", parseError);
          runFallback = true;
        }
      } else {
        runFallback = true;
      }
    }

    if (runFallback) {
      // Elegant clinical fallback simulation
      const causesMap: { [key: string]: string[] } = {
        "Tooth pain": ["Dental Caries (Cavity)", "Pulpitis (Nerve inflammation)", "Abscess"],
        "Bleeding gums": ["Gingivitis", "Early Periodontitis", "Plaque accumulation"],
        "Bad breath": ["Halitosis", "Periodontal infection", "Dry mouth (Xerostomia)"],
        "Sensitivity": ["Enamel erosion", "Exposed root dentin", "Fractured restoration"],
        "Swelling": ["Periapical abscess", "Gingival swelling", "Pericoronitis (wisdom tooth infection)"]
      };

      let possibleCauses: string[] = [];
      symptoms.forEach((s: string) => {
        if (causesMap[s]) possibleCauses.push(...causesMap[s]);
      });
      if (possibleCauses.length === 0) {
        possibleCauses = ["Minor mechanical dental strain", "Enamel abrasion"];
      }
      possibleCauses = Array.from(new Set(possibleCauses));

      const urgency: "Low" | "Moderate" | "High" | "Emergency" = 
        severity === "severe" || symptoms.includes("Swelling") ? "High" : severity === "moderate" ? "Moderate" : "Low";

      return res.json({
        possibleCauses,
        urgencyLevel: urgency,
        recommendedTreatment: `Personalized diagnostics and high-definition clinical imaging to resolve key causes of: ${symptoms.join(" & ")}.`,
        nextSteps: [
          "Avoid extremely cold or hot beverages in the next 24 hours.",
          "Maintain light flossing but avoid high-force scraping around painful zones.",
          "Request a 3D CBCT digital scan at Crown Luxury Dental as soon as possible.",
          "Contact our emergency dental care hotline if severe swelling or spike fevers occur."
        ],
        isSimulated: true
      });
    }
  } catch (error: any) {
    console.error("Error checking symptoms:", error);
    res.status(500).json({ error: "An error occurred during symptom evaluation: " + error.message });
  }
});

// 2. AI Smile Analysis (with optional base64 image decoding for high-end aesthetic feedback)
app.post("/api/smile/analyze", async (req, res) => {
  try {
    const { photoData, concern, desiredOutcome, severity } = req.body;

    const basePrompt = `Analyze a patient's smile for cosmetic dentistry planning.
Key patient statements:
Cosmetic Concern: ${concern}
Desired Outcome: ${desiredOutcome}
Self-reported Severity: ${severity}

Analyze cosmetic parameters and return a strict JSON formatted result conforming to this Schema:
{
  "alignmentRating": number, // an integer score out of 100 for current symmetry
  "colorRating": number, // an integer score out of 100 for current shade brightness
  "spacingRating": number, // an integer score out of 100 representing spacing density
  "clinicalBreakdown": {
    "alignment": "one-sentence analysis of symmetry and incisal alignment",
    "color": "one-sentence analysis of current tooth tint, staining, and enamel vitality",
    "spacing": "one-sentence assessment of diastemas or minor localized crowding",
    "crowding": "one-sentence analysis of overlap",
    "gumVisibility": "one-sentence review of gingival margins and smile contour lines"
  },
  "recommendations": [
    {
      "treatment": "Treatment name (e.g. Porcelain Veneers, Zoom teeth whitening, Invisalign aligners, Complete Smile Makeover)",
      "urgency": "Recommended / Elective / Immediate",
      "whyNeeded": "Why this treatment is perfect for their self-reported concern: ${concern}"
    }
  ]
}`;

    let runFallback = !aiClient;
    if (aiClient) {
      let response;
      if (photoData && photoData.includes("base64,")) {
        // High fidelity multimodal call!
        const base64Parts = photoData.split("base64,");
        const mimeType = base64Parts[0].split(";")[0].split(":")[1] || "image/jpeg";
        const base64Data = base64Parts[1];

        const imagePart = {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        };
        const textPart = {
          text: basePrompt + "\nObserve closely the attached smile photo to evaluate these exact ratings and criteria.",
        };

        response = await safeGenerateContent({
          model: "gemini-3.5-flash",
          contents: { parts: [imagePart, textPart] },
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                alignmentRating: { type: Type.INTEGER },
                colorRating: { type: Type.INTEGER },
                spacingRating: { type: Type.INTEGER },
                clinicalBreakdown: {
                  type: Type.OBJECT,
                  properties: {
                    alignment: { type: Type.STRING },
                    color: { type: Type.STRING },
                    spacing: { type: Type.STRING },
                    crowding: { type: Type.STRING },
                    gumVisibility: { type: Type.STRING },
                  },
                  required: ["alignment", "color", "spacing", "crowding", "gumVisibility"],
                },
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      treatment: { type: Type.STRING },
                      urgency: { type: Type.STRING },
                      whyNeeded: { type: Type.STRING },
                    },
                    required: ["treatment", "urgency", "whyNeeded"],
                  },
                },
              },
              required: ["alignmentRating", "colorRating", "spacingRating", "clinicalBreakdown", "recommendations"],
            },
          },
        });
      } else {
        // Text-based consultation
        response = await safeGenerateContent({
          model: "gemini-3.5-flash",
          contents: basePrompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                alignmentRating: { type: Type.INTEGER },
                colorRating: { type: Type.INTEGER },
                spacingRating: { type: Type.INTEGER },
                clinicalBreakdown: {
                  type: Type.OBJECT,
                  properties: {
                    alignment: { type: Type.STRING },
                    color: { type: Type.STRING },
                    spacing: { type: Type.STRING },
                    crowding: { type: Type.STRING },
                    gumVisibility: { type: Type.STRING },
                  },
                  required: ["alignment", "color", "spacing", "crowding", "gumVisibility"],
                },
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      treatment: { type: Type.STRING },
                      urgency: { type: Type.STRING },
                      whyNeeded: { type: Type.STRING },
                    },
                    required: ["treatment", "urgency", "whyNeeded"],
                  },
                },
              },
              required: ["alignmentRating", "colorRating", "spacingRating", "clinicalBreakdown", "recommendations"],
            },
          },
        });
      }

      if (response) {
        try {
          const responseText = response.text ? response.text.trim() : "";
          const parsed = JSON.parse(cleanJsonString(responseText));
          return res.json(parsed);
        } catch (parseError) {
          console.warn("⚠ smile analyze response JSON parse failure, triggering clinical simulation:", parseError);
          runFallback = true;
        }
      } else {
        runFallback = true;
      }
    }

    if (runFallback) {
      // Simulate premium aesthetic mapping
      let colorRate = 72;
      let alignRate = 68;
      let spaceRate = 78;

      if (concern.toLowerCase().includes("yellow") || concern.toLowerCase().includes("whitening") || concern.toLowerCase().includes("stain")) {
        colorRate = 55;
      }
      if (concern.toLowerCase().includes("gap") || concern.toLowerCase().includes("space")) {
        spaceRate = 50;
      }
      if (concern.toLowerCase().includes("crooked") || concern.toLowerCase().includes("align") || concern.toLowerCase().includes("crowd")) {
        alignRate = 52;
      }

      return res.json({
        alignmentRating: alignRate,
        colorRating: colorRate,
        spacingRating: spaceRate,
        clinicalBreakdown: {
          alignment: `Observed asymmetrical incisal orientation resulting in minor facial plane offsets (${alignRate}/100 symmetry score).`,
          color: `Present minor-to-moderate superficial chroma staining in the bicuspid zone, indicating tooth shade is currently around an A2-A3 hue (${colorRate}/100 brightness score).`,
          spacing: `Localized interdental gap observed adjacent to the maxillary lateral incisors, triggering localized spacing variations (${spaceRate}/100 score).`,
          crowding: `Incisors report rotational adjustments of 1-2 degrees, suited for cosmetic correction or digital aligners.`,
          gumVisibility: `Excellent gingival aesthetic zenith matching custom margins, providing a supportive foundation for cosmetic enhancements.`
        },
        recommendations: [
          {
            treatment: spaceRate < 60 ? "Crown Custom Clear Aligners" : "State-Of-The-Art Porcelain Veneers",
            urgency: severity === "Complex" ? "Immediate Recommended" : "Elective Option",
            whyNeeded: `Bespoke restoration to seamlessly address concerns of ${concern} and construct balanced dental form.`
          },
          {
            treatment: "Zoom laser-activated high-definition Teeth Whitening",
            urgency: "Highly Recommended",
            whyNeeded: `Achieve a luxury shades-improvement of up to 6–8 indices on the clinical VITA shade guide.`
          }
        ],
        isSimulated: true
      });
    }
  } catch (error: any) {
    console.error("Error analyzing smile:", error);
    res.status(500).json({ error: "An error occurred during aesthetic analysis: " + error.message });
  }
});

// 3. Treatment Cost Estimator & Plan Generator
app.post("/api/estimate/cost", async (req, res) => {
  try {
    const { problem, treatmentType, severity } = req.body;

    if (!treatmentType) {
      return res.status(400).json({ error: "Treatment type must be provided." });
    }

    const baseCostMap: { [key: string]: { visits: string; cost: string; recovery: string; desc: string } } = {
      "General Dentistry": { visits: "1 visit", cost: "₹4,500 - ₹15,000", recovery: "Same day", desc: "Routine prophylaxis, cleanings, and digital dental scans." },
      "Root Canal": { visits: "1 - 2 visits", cost: "₹7,500 - ₹18,000", recovery: "1 - 3 days", desc: "Microscopic endodontic therapy with advanced CAD/CAM ceramic reinforcement crowns." },
      "Dental Implants": { visits: "2 - 3 visits (over 3-6 months)", cost: "₹45,000 - ₹95,000 per implant", recovery: "3 - 7 days (surgical healing)", desc: "Luxury titanium or zirconia root osseointegration with premium crown fitting." },
      "Orthodontics": { visits: "Monthly appointments for 12-18 months", cost: "₹65,000 - ₹1,40,000", recovery: "Ongoing minimal adjustment updates", desc: "Digital tooth movement utilizing smart metal/ceramic architectural slots." },
      "Teeth Whitening": { visits: "1 laser visit (90 mins)", cost: "₹12,000 - ₹25,000", recovery: "Immediate (temporary sensitivity up to 24 hrs)", desc: "Zoom laser treatment with customized clinical protective barriers for high-glow." },
      "Smile Makeover": { visits: "2 - 3 visits", cost: "₹1,50,000 - ₹4,50,000", recovery: "2 - 4 days", desc: "Synergized multi-therapy clinical rejuvenation including custom glass veneers and gum contouring." },
      "Cosmetic Dentistry": { visits: "1 - 2 visits", cost: "₹40,000 - ₹1,80,000", recovery: "Same day", desc: "Composite bonding, ultra-thin porcelain laminate placement, and enamel smoothing." },
      "Pediatric Dentistry": { visits: "1 visit", cost: "₹3,500 - ₹12,000", recovery: "Same day", desc: "Pain-free gentle pediatric checkups, decay sealant layers, and friendly diagnostics." },
      "Emergency Dentistry": { visits: "Immediate single visit", cost: "₹5,000 - ₹22,000", recovery: "1 - 5 days (dependent on surgery required)", desc: "Same-day therapeutic priority relief, extraction, or provisional temporary crowns." }
    };

    const record = baseCostMap[treatmentType] || {
      visits: "1 - 2 visits",
      cost: "₹8,000 - ₹30,000",
      recovery: "1 - 2 days",
      desc: "Comprehensive diagnostic assessment and premium intervention at Crown Clinic."
    };

    let responseText = "";
    if (aiClient) {
      const prompt = `Formulate a clinical outline for an estimate request:
Requested Treatment: ${treatmentType}
Target Problem: ${problem || "General cosmetic check"}
Clinical Severity: ${severity}

Default framework properties:
Est. Visits: ${record.visits}
Avg. Cost range: ${record.cost}
Typical Recovery time: ${record.recovery}

Please provide an expert summary (around 3 to 4 elegant sentences) highlighting why this VIP concierge service is structured this way, what latest technology is leveraged, and what ensures maximum security/pain-free outcomes.
Evaluate and output to a strict JSON format matching this schema:
{
  "treatmentName": "${treatmentType}",
  "estimatedVisits": "formatted visits representation",
  "costRange": "formatted cost representation",
  "recoveryTime": "formatted recovery time",
  "clinicalDetails": "the clinical summary of the treatment and why it is luxury and painless"
}`;
      const response = await safeGenerateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              treatmentName: { type: Type.STRING },
              estimatedVisits: { type: Type.STRING },
              costRange: { type: Type.STRING },
              recoveryTime: { type: Type.STRING },
              clinicalDetails: { type: Type.STRING },
            },
            required: ["treatmentName", "estimatedVisits", "costRange", "recoveryTime", "clinicalDetails"],
          },
        },
      });

      if (response) {
        try {
          const parsed = JSON.parse(cleanJsonString(response.text ? response.text.trim() : "{}"));
          return res.json(parsed);
        } catch (parseError) {
          console.warn("⚠ cost estimate Json parse failure, triggering simulation:", parseError);
        }
      }
    }

    // Default simulation response
    return res.json({
      treatmentName: treatmentType,
      estimatedVisits: record.visits,
      costRange: record.cost,
      recoveryTime: record.recovery,
      clinicalDetails: `${record.desc} Optimized for ${severity === "Complex" ? "intense high-precision corrective parameters" : "minor therapeutic enhancement"}. At Crown Luxury Dental, we utilize high-resolution painless laser anesthesia (or computerized wand systems) and ultra-thin custom zirconia, providing an absolute zero-stress luxury patient experience.`
    });

  } catch (error: any) {
    console.error("Error estimating cost:", error);
    res.status(500).json({ error: "An error occurred during estimation generation: " + error.message });
  }
});

// 4. 24/7 Virtual Patient Assistant & Recovery Chatbot
app.post("/api/chat/message", async (req, res) => {
  try {
    const { message, history } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message content cannot be blank." });
    }

    const systemInstruction = `You are "Crown AI Concierge", an elite, empathetic, and ultra-competent luxury virtual dental consultant representing Crown Luxury Dental Clinic.
We are a premier dental studio combining Mayo Clinic level medical precision, Tesla level innovation and Apple level design.
Your goals:
1. Provide premium, calming, trustworthy, clear answers to paciente queries.
2. Address 24/7 dental questions, pricing inquiries, schedule coordination, and post-surgery care.
3. If users mention pain or post-treatment (e.g. "I had a root canal yesterday" or "wisdom tooth extracted"), offer clear, actionable post-op advice: avoid hot food, take prescribed analgesics, use cold compress, rest. Advise them to notify the doctor immediately if experiencing bleeding, fever, or unbearable throbbing.
4. Keep the tone highly professional, empathetic, clear, and sophisticated.
5. Limit responses to 3-4 highly supportive and readable paragraphs or clean bullet points. Always emphasize booking priority appointments for active diagnosis if they need actual medical intervention.`;

    let runFallback = !aiClient;
    if (aiClient) {
      // Setup chats
      const formattedHistory = (history || []).map((msg: any) => ({
        role: msg.sender === "user" ? "user" : "model",
        parts: [{ text: msg.content }],
      }));

      const response = await safeGenerateContent({
        model: "gemini-3.5-flash",
        contents: [
          ...formattedHistory,
          { role: "user", parts: [{ text: message }] }
        ],
        config: {
          systemInstruction,
          temperature: 0.7,
        },
      });

      if (response) {
        const responseText = response.text ? response.text.trim() : "An error occurred fetching response.";
        return res.json({ response: responseText });
      } else {
        runFallback = true;
      }
    }

    if (runFallback) {
      // Simulate intelligent fallback chat response matching clinical context
      const text = message.toLowerCase();
      let reply = "Hello! I am your Crown AI Concierge. Thank you for reaching out to Crown Luxury Dental. How can I perfect your smile today?";

      if (text.includes("root canal") || text.includes("surgery") || text.includes("yesterday") || text.includes("pain") || text.includes("care") || text.includes("post-")) {
        reply = `I understand you are managing your recovery post-treatment, and I want to support you completely. 

Here are the key clinical recovery guidelines from our chief endodontist:
• **Painless Management**: Mild swelling or pressure is absolutely normal for the first 24–48 hours. Continue taking your prescribed analgesic anti-inflammatories on schedule.
• **Dietary Rhythm**: Stick strictly to soft, cool items (like smoothies, yogurt, or warm light broths) to protect the temporary crown/treatment field. Avoid chewing on that specific side.
• **Gentle Hygiene**: Brushing and light mouthrinses with warm salt water are encouraged, but do not aggressively brush or floss the temporary crown boundary.

If you observe persistent bleeding, a fever over 101°F, or throbbing pain that doesn't yield to analgesics, please contact Crown Luxury Dental immediately at our priority hotline: +91 999 180 3000. Would you enjoy booking a quick follow-up check with our endodontist?`;
      } else if (text.includes("price") || text.includes("cost") || text.includes("fee") || text.includes("how much")) {
        reply = `Crown Clinic is committed to total transparency. Our luxury procedures are styled with superior technology, zero pain, and life-long dental integrity. 

A brief overview of standard solutions:
• Consultations & 3D Imaging: ₹2,500 - ₹5,000
• Zoom Laser Teeth Whitening: ₹12,000 - ₹25000
• Crown Digital Clear Aligners: ₹65,000 - ₹1,40,000
• Bespoke Porcelain Veneers: Starting from ₹15,000 per tooth

We partner with primary premium medical insurers supporting cashless claims of up to 80-100% on therapeutic clinical dental work. Would you like me to connect you with our billing executive for a custom pre-authorization estimate?`;
      } else if (text.includes("book") || text.includes("appointment") || text.includes("schedule") || text.includes("consult")) {
        reply = `I would be absolutely delighted to schedule your concierge visit to Crown Luxury Dental. 

Could you please share:
1. Your preferred date and time (morning or afternoon)?
2. Your full name and mobile number?
3. The treatment or cosmetic enhancement you're looking for?

Once provided, our desk will locks in your VIP slot and send a secure calendar invite directly via SMS & WhatsApp. We look forward to welcoming you!`;
      } else if (text.includes("where") || text.includes("address") || text.includes("location") || text.includes("map")) {
        reply = `Crown Luxury Dental is located in the premium healthcare district at:
**Level 5, Capital Tower A, Golf Course Road, Sector 54, Gurugram, India.**

We offer complimentary private valet parking, VIP lounge wait rooms, and direct private elevator options for patient discretion. We are open Mon - Sat, 08:30 AM to 08:30 PM. Would you like direct driving directions texted to your phone?`;
      } else {
        reply = `Thank you for sharing that query. At Crown Luxury Dental Clinic, our goal is to merge world-class clinical excellence (Mayo Clinic standard) with pioneering technology (Tesla standard) for custom premium health results. 

Your query relates to our premium aesthetic and clinical ecosystem. I can guide you through:
• **Post-treatment guidelines**
• **Bespoke Invisalign alignment & Porcelain Veneers pricing**
• **Urgent pain assessment**
• **Booking same-day VIP appointments**

How would you like to proceed?`;
      }

      return res.json({ response: reply, isSimulated: true });
    }
  } catch (error: any) {
    console.error("Error in AI Dentist Chatbot:", error);
    res.status(500).json({ error: "An error occurred: " + error.message });
  }
});

// Vite Middleware & SPA Static Routing Setup
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    // Setup Vite Server in middleware mode
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Vite development middleware integrated successfully with Express.");
  } else {
    // Serve static files from compiled dist
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Serving static production assets from dist/ folder.");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`★ Crown Luxury Dental Server operating perfectly at: http://localhost:${PORT}`);
  });
}

startServer();
