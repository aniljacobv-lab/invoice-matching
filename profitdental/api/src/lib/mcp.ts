// ProfitDental as an MCP connector, so Claude and other assistants can ask the practice's agents directly,
// the way they reach Centauri. The transport is the P360 platform's (functions/roxi-mcp.js): MCP
// Streamable HTTP, stateless: POST one JSON-RPC message or a batch, answered as JSON; notifications get
// 202; GET answers 405.
//
// Unlike Roxi's public connector this one holds a practice's own numbers, so it is closed unless a token is
// set: PROFITDENTAL_MCP_TOKEN, sent as "Authorization: Bearer <token>" or in the address as /mcp/<token>
// (the form Centauri gives assistants that cannot send a header).
//
// Every tool is read-only and returns totals: what the agents ask, the plan, the record of decisions, the
// local market. No tool returns a patient, and there is no tool that changes anything.
import { timingSafeEqual } from 'node:crypto';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const negotiate = (v: unknown) => (typeof v === 'string' && VERSIONS.includes(v) ? v : VERSIONS[0]!);
export const MCP_SERVER = { name: 'profitdental', title: 'ProfitDental', version: '1.0.0' };
const INSTRUCTIONS = 'ProfitDental is a dental practice\'s own intelligence: agents that watch the schedule, the patient lists, the marketing, the practices nearby, local demand, community events and the team, and prepare decisions for the dentist. ' +
  'Start with practice_overview. Use decisions_waiting for what the dentist is being asked, profit_plan for chair time and profit per chair-hour, decision_record for what was decided before and how it turned out. ' +
  'Everything here is read-only and is counts and dollar totals: no patient is ever named. Figures marked SAMPLE are the built-in demonstration practice, not a real one. The agents prepare; the dentist decides.';

export interface McpTool { name: string; title: string; description: string; inputSchema: Record<string, unknown>; run(args: Record<string, unknown>): string | Promise<string> }
type Msg = { jsonrpc?: string; id?: unknown; method?: string; params?: { protocolVersion?: unknown; name?: unknown; arguments?: unknown } };
export interface McpReply { status: number; body: unknown; headers?: Record<string, string> }

export function createMcp({ tools, token, log = console }: { tools: McpTool[]; token: string; log?: { warn?(...a: unknown[]): void } }) {
  const listed = tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }));
  const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  /** whether a request may use the connector: the bearer token, or the token as the last part of the address */
  const admits = (authorization: string | undefined, pathToken: string | undefined) => { if (!token) return false; const h = /^Bearer\s+(\S+)/i.exec(authorization ?? '')?.[1]; return (!!h && same(h, token)) || (!!pathToken && same(pathToken, token)); };

  async function message(m: Msg): Promise<unknown> {
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'invalid request' } };
    if (m.id === undefined || m.id === null || !m.method) return null;   // a notification, or a client's response: nothing to answer
    const reply = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result });
    switch (m.method) {
      case 'initialize': return reply({ protocolVersion: negotiate(m.params?.protocolVersion), capabilities: { tools: { listChanged: false } }, serverInfo: MCP_SERVER, instructions: INSTRUCTIONS });
      case 'ping': return reply({});
      case 'tools/list': return reply({ tools: listed });
      case 'tools/call': {
        const tool = tools.find((t) => t.name === m.params?.name); if (!tool) return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `unknown tool: ${String(m.params?.name)}` } };
        const args = m.params?.arguments && typeof m.params.arguments === 'object' ? (m.params.arguments as Record<string, unknown>) : {};
        try { return reply({ content: [{ type: 'text', text: await tool.run(args) }] }); }
        catch (e) { log.warn?.(`[mcp] ${tool.name}: ${(e as Error).message}`); return reply({ content: [{ type: 'text', text: (e as Error).message }], isError: true }); }
      }
    }
    return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `method not found: ${m.method}` } };
  }

  /** one HTTP request to the endpoint */
  async function handle(req: { method: string; path: string; authorization?: string; pathToken?: string; body: unknown }): Promise<McpReply> {
    /* no OAuth here: discovery answers 404, so a client never takes this for an OAuth server and asks for the token instead */
    if (/\/\.well-known\/(oauth-protected-resource|oauth-authorization-server|openid-configuration)/.test(req.path)) return { status: 404, body: { error: 'this connector takes a bearer token, not a sign-in' } };
    if (!token) return { status: 404, body: { error: 'the connector is off: set PROFITDENTAL_MCP_TOKEN to switch it on' } };
    if (req.method !== 'POST') return { status: 405, headers: { Allow: 'POST' }, body: { error: 'POST JSON-RPC messages to this MCP endpoint; no SSE stream is offered' } };
    if (!admits(req.authorization, req.pathToken)) return { status: 401, headers: { 'WWW-Authenticate': 'Bearer' }, body: { error: 'a valid token is needed' } };
    let body = req.body;
    if (typeof body === 'string' || Buffer.isBuffer(body)) { try { body = JSON.parse(String(body)); } catch { return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } } }; } }
    if (Array.isArray(body)) {
      if (!body.length || body.length > 20) return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'batch of 1 to 20 messages' } } };
      const out = (await Promise.all(body.map((m) => message(m as Msg)))).filter(Boolean); return out.length ? { status: 200, body: out } : { status: 202, body: '' };
    }
    const out = await message(body as Msg); return out ? { status: 200, body: out } : { status: 202, body: '' };
  }
  return { handle, message, admits, enabled: !!token, tools: listed };
}
