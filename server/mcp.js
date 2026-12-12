'use strict';
// A small, dependency-free Model Context Protocol server for stdio.
//
// It does the few things this connector needs: answer `initialize`, list tools,
// run a tool, and answer `ping`. Messages are JSON-RPC 2.0, one per line, on
// stdin/stdout (the MCP stdio transport). Nothing here opens a network
// connection. Logs go to stderr so they never mix with protocol messages.
//
// `schema` below builds the JSON Schema each tool advertises and checks the
// arguments Claude sends against it, so a bad call gets a clear error.

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

// ---------------------------------------------------------------- argument schemas

class Field {
  constructor(type, extra = {}) {
    this.json = { type, ...extra };
    this.isOptional = false;
  }
  describe(text) { this.json.description = text; return this; }
  optional() { this.isOptional = true; return this; }
  int() { this.json.type = 'integer'; return this; }
  min(n) { this.json[this.json.type === 'string' ? 'minLength' : 'minimum'] = n; return this; }
  max(n) { this.json[this.json.type === 'string' ? 'maxLength' : 'maximum'] = n; return this; }

  check(name, value) {
    const j = this.json;
    if (j.enum) {
      if (!j.enum.includes(value)) return `"${name}" must be one of: ${j.enum.join(', ')}`;
      return null;
    }
    if (j.type === 'string') {
      if (typeof value !== 'string') return `"${name}" must be text`;
      if (j.minLength != null && value.length < j.minLength) return `"${name}" must not be empty`;
      if (j.maxLength != null && value.length > j.maxLength) return `"${name}" is too long`;
    } else if (j.type === 'integer' || j.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `"${name}" must be a number`;
      if (j.type === 'integer' && !Number.isInteger(value)) return `"${name}" must be a whole number`;
      if (j.minimum != null && value < j.minimum) return `"${name}" must be at least ${j.minimum}`;
      if (j.maximum != null && value > j.maximum) return `"${name}" must be at most ${j.maximum}`;
    } else if (j.type === 'boolean') {
      if (typeof value !== 'boolean') return `"${name}" must be true or false`;
    }
    return null;
  }
}

const schema = {
  string: () => new Field('string'),
  number: () => new Field('number'),
  boolean: () => new Field('boolean'),
  enum: (values) => new Field('string', { enum: [...values] }),
};

function toJsonSchema(shape) {
  const properties = {};
  const required = [];
  for (const [key, field] of Object.entries(shape || {})) {
    properties[key] = field.json;
    if (!field.isOptional) required.push(key);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

function checkArgs(shape, args) {
  const problems = [];
  for (const [key, field] of Object.entries(shape || {})) {
    const v = args[key];
    if (v === undefined || v === null) {
      if (!field.isOptional) problems.push(`"${key}" is required`);
      continue;
    }
    const p = field.check(key, v);
    if (p) problems.push(p);
  }
  for (const key of Object.keys(args)) if (!shape || !(key in shape)) problems.push(`unknown argument "${key}"`);
  return problems;
}

// ---------------------------------------------------------------- server

class Server {
  constructor(info) {
    this.info = info;
    this.tools = new Map();
  }

  registerTool(name, def, handler) {
    this.tools.set(name, { name, def, handler });
  }

  listTools() {
    return [...this.tools.values()].map(({ name, def }) => ({
      name,
      title: def.title,
      description: def.description,
      inputSchema: toJsonSchema(def.inputSchema),
      ...(def.annotations ? { annotations: { title: def.title, ...def.annotations } } : {}),
    }));
  }

  async handle(msg) {
    const { id, method, params } = msg;
    switch (method) {
      case 'initialize': {
        const asked = params && params.protocolVersion;
        return {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: this.info,
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: this.listTools() };
      case 'tools/call': {
        const tool = this.tools.get(params && params.name);
        if (!tool) throw rpcError(-32602, `Unknown tool: ${params && params.name}`);
        const args = (params && params.arguments) || {};
        const problems = checkArgs(tool.def.inputSchema, args);
        if (problems.length) return { isError: true, content: [{ type: 'text', text: 'Invalid arguments: ' + problems.join('; ') }] };
        return await tool.handler(args);
      }
      default:
        if (id === undefined) return undefined; // a notification we don't need
        throw rpcError(-32601, `Method not found: ${method}`);
    }
  }

  connectStdio() {
    let buffer = '';
    const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
    const onMessage = async (msg) => {
      if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return;
      if (!('method' in msg)) return; // a response to us; we send no requests
      const isRequest = msg.id !== undefined && msg.id !== null;
      try {
        const result = await this.handle(msg);
        if (isRequest) send({ jsonrpc: '2.0', id: msg.id, result: result || {} });
      } catch (err) {
        if (isRequest) send({ jsonrpc: '2.0', id: msg.id, error: { code: err.code || -32603, message: err.message || String(err) } });
      }
    };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch {
          send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
          continue;
        }
        if (Array.isArray(msg)) msg.forEach(onMessage); else onMessage(msg);
      }
    });
    process.stdin.on('end', () => process.exit(0));
  }
}

function rpcError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

module.exports = { Server, schema };
