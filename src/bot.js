const MENU = [
  '👾 *GOBLIN NEXUS*',
  'Connect. Automate. Evolve.',
  '',
  '*Commands / Amri*',
  '.menu — List commands',
  '.help — Help / Msaada',
  '.ping — Check connection',
  '.about — About Nexus',
  '.services — Services',
  '.support — Human support',
  '.privacy — Privacy',
  '.time — East Africa time',
  '.ai — Optional AI help'
].join('\n');

const commands = {
  menu: () => MENU,
  help: () => 'Karibu GOBLIN NEXUS! Andika .menu kuona amri. / Type .menu to see commands.',
  ping: () => '🟢 NEXUS online. Pong!',
  about: () => 'GOBLIN NEXUS — a Goblin Studio WhatsApp Business assistant. Connect. Automate. Evolve.',
  services: () => 'Huduma / Services:\n• Software and websites\n• AI & automation\n• Digital products\n• IT support\n\nType .support for human assistance.',
  support: (context) => context.supportUrl ? 'Human support / Msaada: ' + context.supportUrl : 'Human support is not configured yet. Please contact the business through its official contact channel.',
  privacy: () => 'NEXUS responds to messages you send it. This MVP does not store conversation text, retrieve hidden content, or send unsolicited messages. Optional .ai requests are sent to an AI provider only after explicit confirmation; do not include private information.',
  time: (context) => 'East Africa Time: ' + new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Dar_es_Salaam', dateStyle: 'medium', timeStyle: 'medium'
  }).format(context.now || new Date())
};

export function classify(text) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (!value || value.length > 4000) return { kind: 'ignore' };
  if (!value.startsWith('.')) {
    if (/^(hi|hello|hey|habari|mambo|salama|karibu|hello nexus)[!.\s]*$/i.test(value)) return { kind: 'command', name: 'menu', args: '' };
    return { kind: 'unsupported' };
  }
  const match = /^\.([a-z][a-z0-9-]{0,30})(?:\s+([\s\S]*))?$/i.exec(value);
  if (!match) return { kind: 'unsupported' };
  return { kind: 'command', name: match[1].toLowerCase(), args: (match[2] || '').trim() };
}

export async function replyFor(text, context = {}) {
  const command = classify(text);
  if (command.kind === 'ignore') return null;
  if (command.kind === 'unsupported') return 'Karibu! Type .menu for available commands, or .support for help.';
  if (command.name === 'ai') {
    if (!context.aiEnabled || !context.askAI) return 'AI is not connected. Use .menu or .support.';
    if (!command.args.startsWith('confirm ')) return 'AI requests are sent to an external AI provider. Do not share passwords, financial details, phone numbers, or private information. To proceed, type .ai confirm [general question].';
    const prompt = command.args.slice(8).trim();
    if (!prompt || prompt.length > 500 || /(?:\b(?:password|passcode|pin|otp|api.?key|account.?number|credit.?card|bank.?account|nida|passport|nywila|neno la siri)\b|\b\d{7,}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[\d ()-]{8,}\d))/i.test(prompt)) {
      return 'Please ask a general question of 500 characters or less, without private information.';
    }
    try {
      const answer = await context.askAI(prompt);
      return typeof answer === 'string' && answer.trim() ? answer.trim().slice(0, 2000) + '\n\n— AI-generated reply' : 'AI is temporarily unavailable.';
    } catch {
      return 'AI is temporarily unavailable. Please try .support.';
    }
  }
  const handler = Object.hasOwn(commands, command.name) ? commands[command.name] : null;
  return handler ? handler(context) : 'Command not found. Andika .menu kuona amri zote.';
}
