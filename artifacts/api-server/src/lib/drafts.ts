import { themeLabel } from "./themes";
import { logger } from "./logger";

export interface DraftContext {
  sourceType: "survey" | "review";
  channel: string | null;
  propertyName: string;
  rating: number | null;
  nps: number | null;
  text: string;
  detectedTheme: string | null;
  variant: boolean; // true when regenerating an alternative
}

const OPENINGS_PUBLIC = [
  "Thank you for taking the time to share this with us.",
  "We really appreciate you letting us know about your stay.",
  "Thank you for your candid feedback about your recent visit.",
];

const OPENINGS_PRIVATE = [
  "Thank you for completing our guest survey — your feedback goes straight to the team.",
  "We read every survey response personally, and yours stood out.",
  "Thank you for telling us honestly about your stay.",
];

function issueLine(theme: string | null): string {
  switch (theme) {
    case "checkin":
      return "The wait you experienced at arrival is not the welcome we aim for, and we are reworking our check-in staffing at peak hours.";
    case "housekeeping":
      return "The cleanliness issues you describe fall short of our housekeeping standards, and our Executive Housekeeper has been made aware.";
    case "fnb":
      return "Your comments about our dining experience have been shared directly with our F&B leadership team.";
    case "maintenance":
      return "The room maintenance problems you encountered should have been caught before your arrival — our engineering team is following up.";
    case "noise":
      return "A restful night is the very least you should expect from us, and we are sorry the noise disturbed your stay.";
    case "wifi":
      return "Reliable Wi-Fi matters, and our IT team is reviewing connectivity on the floors you stayed on.";
    case "value":
      return "We want every guest to feel their stay was worth it, and your comments on value are being taken seriously.";
    case "staff":
      return "The service you described is not the standard we train for, and we are addressing it with the team.";
    default:
      return "What you described is not the experience we want any guest to have, and we are following up internally.";
  }
}

export function templateDraft(ctx: DraftContext): string {
  const openings =
    ctx.sourceType === "review" ? OPENINGS_PUBLIC : OPENINGS_PRIVATE;
  const opening = openings[ctx.variant ? 1 : 0]!;
  const issue = issueLine(ctx.detectedTheme);
  if (ctx.sourceType === "review") {
    return `Dear guest,\n\n${opening} ${issue}\n\nWe would welcome the chance to make this right. Please reach out to us directly at ${ctx.propertyName} so our guest relations team can reconnect with you personally — we take feedback shared on ${ctx.channel ?? "this platform"} seriously and would value the opportunity to restore your confidence in us.\n\nWarm regards,\nGuest Experience Team, ${ctx.propertyName}`;
  }
  return `Dear guest,\n\n${opening} ${issue}\n\nBecause you shared this with us directly, I would like to follow up with you personally in the next 48 hours to hear more and put things right — including looking at how we can make your next stay with ${ctx.propertyName} the one you deserved this time.\n\nWith thanks,\nGuest Experience Team, ${ctx.propertyName}`;
}

export async function aiDraft(ctx: DraftContext): Promise<string | null> {
  try {
    const { openai } = await import(
      "@workspace/integrations-openai-ai-server"
    );
    const isPublic = ctx.sourceType === "review";
    const system = `You write guest-recovery replies for Dimora Hotels in a warm, personable, professional brand voice. Never use emojis. Keep it under 140 words. ${
      isPublic
        ? `This reply will be posted PUBLICLY on ${ctx.channel ?? "an OTA"} — be careful, never admit liability in detail, never mention compensation publicly, and warmly invite the guest to reconnect privately with the hotel.`
        : "This is a PRIVATE reply to a guest survey — be direct about following up personally within 48 hours and about fixing the specific issue."
    }`;
    const user = `Property: ${ctx.propertyName}\n${
      ctx.rating != null ? `Review rating: ${ctx.rating}/5\n` : ""
    }${ctx.nps != null ? `Survey NPS score: ${ctx.nps}/10\n` : ""}Detected issue theme: ${
      themeLabel(ctx.detectedTheme) ?? "unclear"
    }\nGuest wrote: "${ctx.text.slice(0, 800)}"\n\nWrite the reply${
      ctx.variant ? " (a fresh alternative version with a different angle and opening)" : ""
    }. Sign off as "Guest Experience Team, ${ctx.propertyName}".`;
    const response = await openai.chat.completions.create({
      model: "gpt-5.6-luna",
      max_completion_tokens: 8192,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    const content = response.choices[0]?.message?.content?.trim();
    return content && content.length > 0 ? content : null;
  } catch (err) {
    logger.warn({ err }, "AI draft generation failed; using template");
    return null;
  }
}
