const form = document.querySelector('#composer');
const input = document.querySelector('#command');
const chat = document.querySelector('#chat');
const send = document.querySelector('#send');
function add(text, role) {
  const node = document.createElement('p');
  node.className = 'bubble ' + role;
  node.textContent = text;
  chat.append(node);
  chat.scrollTop = chat.scrollHeight;
}
async function run(text) {
  text = text.trim();
  if (!text || send.disabled) return;
  add(text, 'user'); input.value = ''; send.disabled = true;
  try {
    const response = await fetch('/api/demo/reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const data = await response.json();
    add(response.ok ? data.reply || 'No reply.' : data.error || 'Something went wrong.', 'bot');
  } catch { add('Connection unavailable. Try again.', 'bot'); }
  finally { send.disabled = false; input.focus(); }
}
form.addEventListener('submit', e => { e.preventDefault(); void run(input.value); });
document.querySelectorAll('[data-command]').forEach(b => b.addEventListener('click', () => { void run(b.dataset.command); }));
