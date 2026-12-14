// Sevrii no longer runs its own AI for owners: the Brain, the panel chats, the
// page chat's automatic replies, the daily marketing agent and the marketplace
// category guess are off. The owner does all of that with their own Claude,
// connected to Sevrii (see /claude and lib/mcpTools.ts), so nothing here spends
// Sevrii's Claude credit. The code stays: setting this to false brings it back.
// Service agents (the AI an owner sells, which answers customers on its own)
// are not covered here: they run on their own key (MODEL_API_KEY).
export const INTERNAL_AI_OFF = true;
