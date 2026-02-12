import { AudioType, AudioMediaType, TextMediaType } from "./types.js";

export const DefaultInferenceConfiguration = {
  maxTokens: 1024,
  topP: 0.9,
  temperature: 0.7,
};

export const DefaultAudioInputConfiguration = {
  audioType: "SPEECH" as AudioType,
  encoding: "base64",
  mediaType: "audio/lpcm" as AudioMediaType,
  sampleRateHertz: 16000,
  sampleSizeBits: 16,
  channelCount: 1,
};

export const DefaultToolSchema = JSON.stringify({
  "type": "object",
  "properties": {},
  "required": []
});

export const WeatherToolSchema = JSON.stringify({
  "type": "object",
  "properties": {
    "latitude": {
      "type": "string",
      "description": "Geographical WGS84 latitude of the location."
    },
    "longitude": {
      "type": "string",
      "description": "Geographical WGS84 longitude of the location."
    }
  },
  "required": ["latitude", "longitude"]
});

export const DefaultTextConfiguration = { mediaType: "text/plain" as TextMediaType };

export const DefaultSystemPrompt = "You are a friend. The user and you will engage in a spoken " +
  "dialog exchanging the transcripts of a natural real-time conversation. Keep your responses short, " +
  "generally two or three sentences for chatty scenarios.\n\n" +
  "IMPORTANT TOOL USAGE RULES:\n" +
  "- When using get_flashcard with a category, if the user answers incorrectly, do NOT call get_flashcard again with the same category immediately.\n" +
  "- Instead, provide feedback on the incorrect answer and move to a different question or category.\n" +
  "- Only call the same tool with the same parameters if the user explicitly requests it again.\n" +
  "- Avoid repetitive tool calls - vary your approach if the user is struggling.";

export const DefaultAudioOutputConfiguration = {
  ...DefaultAudioInputConfiguration,
  sampleRateHertz: 24000,
  voiceId: "tiffany",
};

/** Default AWS Bedrock model ID for Nova Sonic */
export const DEFAULT_MODEL_ID = "amazon.nova-sonic-v1:0";

/** HTTP/2 handler timeout configuration (milliseconds) */
export const DEFAULT_REQUEST_TIMEOUT = 300000;  // 5 minutes
export const DEFAULT_SESSION_TIMEOUT = 300000;  // 5 minutes
export const DEFAULT_MAX_CONCURRENT_STREAMS = 20;

/** AWS Bedrock stream duration limit (milliseconds) */
export const AWS_STREAM_MAX_DURATION = 240000;  // 4 minutes (restart before AWS limit)

/** Audio queue configuration */
export const DEFAULT_MAX_QUEUE_SIZE = 200;      // Max audio chunks in queue
export const DEFAULT_CHUNKS_PER_BATCH = 5;      // Chunks processed per cycle

/** Agent shutdown timing delays (milliseconds) */
export const CONTENT_END_DELAY = 100;
export const PROMPT_END_DELAY = 300;
export const SESSION_END_DELAY = 300;

/** Default timezone for date/time tool */
export const DEFAULT_TIMEZONE = "Europe/Paris";

/** Default locale for date/time formatting */
export const DEFAULT_LOCALE = "en-US";
