export interface Block {
  kind: 'heading' | 'text' | 'item' | 'cell' | 'code';
  text: string;
  /** True for the first line of a numbered instruction. */
  instruction: boolean;
  /** Offset in the storage body where a new paragraph can be inserted. */
  insertAt: number;
}

export interface Page {
  id: string;
  title: string;
  blocks: Block[];
}

export interface Task {
  id: string;
  title: string;
  doneWhen: string;
}

export interface Evidence {
  pageId: string;
  pageTitle: string;
  quote: string;
}

export interface Step extends Evidence {
  action: string;
}

export interface Wall extends Evidence {
  /** What the newcomer needs and no page provides. */
  missing: string;
  question: string;
  searches: string[];
}

export type RunEvent =
  | { type: 'search'; query: string; hits: string[] }
  | { type: 'read'; pageId: string; title: string }
  | { type: 'step'; step: Step }
  | { type: 'blocked'; reason: string; action: string }
  | { type: 'wall'; wall: Wall }
  | { type: 'done' };

export interface Usage {
  input: number;
  output: number;
  calls: number;
}

export interface Attempt {
  status: 'passed' | 'wall' | 'gave_up';
  steps: Step[];
  wall?: Wall;
  events: RunEvent[];
  usage: Usage;
  note?: string;
}

/** The subset of the Forge LLM contract that First Day uses. */
export interface ToolCall {
  id: string;
  type: 'function';
  index: number;
  function: { name: string; arguments: unknown };
}
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: any; tool_calls?: ToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string; name?: string };
export interface Tool {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}
export interface ChatRequest {
  messages: Message[];
  tools: Tool[];
  tool_choice: 'required' | { type: 'function'; function: { name: string } };
  max_completion_tokens: number;
}
export interface ChatResponse {
  choices: { finish_reason: string; message: { role: 'assistant'; content: any; tool_calls?: ToolCall[] } }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}
export type Chat = (request: ChatRequest) => Promise<ChatResponse>;
