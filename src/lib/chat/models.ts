export const AI_MODELS = ["deepseek-reasoner", "deepseek-chat", "glm-4"] as const;

export type AIModel = (typeof AI_MODELS)[number];

export const DEFAULT_AI_MODEL: AIModel = "deepseek-chat";

export function isAIModel(value: string): value is AIModel {
  return AI_MODELS.includes(value as AIModel);
}
