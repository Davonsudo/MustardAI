const BASE = 'http://127.0.0.1:1234';
const STORAGE_KEY = 'lmstudio_chats';
const MAX_TITLE_LEN = 36;
const MAX_CONTEXT_MESSAGES = 100; // last N messages sent to API (full history for most chats)
const SYSTEM_CONTEXT_PROMPT = 'Use the full conversation history above as context. Answer based on what was already discussed.';

const modelSelect = document.getElementById('modelSelect');
const chatContainer = document.getElementById('chatContainer');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const stopBtn = document.getElementById('stopBtn');
const statusEl = document.getElementById('status');
const newChatBtn = document.getElementById('newChatBtn');
const chatListEl = document.getElementById('chatList');

let currentAbortController = null;

let chats = []; // { id, name, messages: [{ role, content }], createdAt }
let currentChatId = null; // null = "new chat" (no chat until first send)

function setStatus(text, isError = false) {
  statusEl.textContent = text || '';
  statusEl.classList.toggle('error', isError);
}

async function loadFromStorage() {
  const o = await chrome.storage.local.get(STORAGE_KEY);
  const data = o[STORAGE_KEY];
  if (data && Array.isArray(data.chats)) {
    chats = data.chats;
    currentChatId = data.currentChatId ?? null;
  } else {
    chats = [];
    currentChatId = null;
  }
}

async function saveToStorage() {
  await chrome.storage.local.set({
    [STORAGE_KEY]: {
      chats,
      currentChatId,
    },
  });
}

function chatTitleFromFirstMessage(firstUserContent) {
  const t = String(firstUserContent || 'New chat').trim();
  const oneLine = t.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= MAX_TITLE_LEN) return oneLine || 'New chat';
  return oneLine.slice(0, MAX_TITLE_LEN).trim() + '…';
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function renderSidebar() {
  const sorted = [...chats].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  chatListEl.innerHTML = sorted
    .map(
      (c) =>
        `<div class="chat-row ${c.id === currentChatId ? 'active' : ''}" data-id="${c.id}">
          <button type="button" class="chat-item" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</button>
          <button type="button" class="chat-menu-btn" aria-label="Chat options">⋯</button>
          <div class="chat-menu">
            <button type="button" class="chat-menu-option" data-action="rename">Rename</button>
            <button type="button" class="chat-menu-option" data-action="delete">Delete</button>
          </div>
        </div>`
    )
    .join('');

  chatListEl.querySelectorAll('.chat-row').forEach((row) => {
    const id = row.dataset.id;
    row.querySelector('.chat-item').addEventListener('click', (e) => {
      if (!e.target.closest('.chat-menu-btn') && !e.target.closest('.chat-menu')) selectChat(id);
    });
    row.querySelector('.chat-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllChatMenus();
      row.querySelector('.chat-menu').classList.add('open');
    });
    row.querySelectorAll('.chat-menu-option').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        if (opt.dataset.action === 'rename') renameChat(id);
        else if (opt.dataset.action === 'delete') deleteChat(id);
        closeAllChatMenus();
      });
    });
  });
}

function closeAllChatMenus() {
  chatListEl.querySelectorAll('.chat-menu').forEach((m) => m.classList.remove('open'));
}

async function renameChat(id) {
  const chat = chats.find((c) => c.id === id);
  if (!chat) return;
  const name = prompt('Rename chat', chat.name);
  if (name == null || name.trim() === '') return;
  chat.name = name.trim().slice(0, MAX_TITLE_LEN);
  await saveToStorage();
  renderSidebar();
}

async function deleteChat(id) {
  chats = chats.filter((c) => c.id !== id);
  if (currentChatId === id) {
    currentChatId = null;
    clearMessages();
  }
  await saveToStorage();
  renderSidebar();
}

function escapeHtml(s) {
  const el = document.createElement('div');
  el.textContent = s;
  return el.innerHTML;
}

/** Escape and turn **text** into <strong>text</strong> */
function formatBold(text) {
  if (!text || typeof text !== 'string') return escapeHtml(text);
  const escaped = escapeHtml(text);
  return escaped.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
}

/** Turn ```lang\ncode``` into <pre><code> with copy button; **text** into bold */
function formatCodeBlocks(text) {
  if (!text || typeof text !== 'string') return formatBold(text);
  const re = /```\s*(\w*)\s*\n?([\s\S]*?)```/g;
  let out = '';
  let lastIndex = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    out += formatBold(text.slice(lastIndex, m.index));
    const lang = (m[1] || 'text').trim().toLowerCase();
    const code = m[2].replace(/\n$/, '').trim();
    out += `<div class="code-block-wrap"><button type="button" class="copy-btn code-copy-btn" aria-label="Copy code">Copy</button><pre><code class="language-${escapeHtml(lang)}">${escapeHtml(code)}</code></pre></div>`;
    lastIndex = re.lastIndex;
  }
  out += formatBold(text.slice(lastIndex));
  return out;
}

function clearMessages() {
  chatContainer.innerHTML = '';
}

function renderMessages(messages) {
  clearMessages();
  (messages || []).forEach((m) => appendMessage(m.role, m.content, false));
}

function newChat() {
  currentChatId = null;
  clearMessages();
  renderSidebar();
  saveToStorage();
}

function selectChat(id) {
  const chat = chats.find((c) => c.id === id);
  if (!chat) return;
  currentChatId = id;
  renderMessages(chat.messages);
  renderSidebar();
  saveToStorage();
}

async function fetchModels() {
  setStatus('Loading models…');
  try {
    const r = await fetch(`${BASE}/v1/models`);
    if (!r.ok) throw new Error(`Models: ${r.status}`);
    const data = await r.json();
    const list = data.data || data.models || [];
    modelSelect.innerHTML = list.length
      ? '<option value="">Select model</option>' +
        list.map((m) => {
          const id = m.id ?? m.name ?? m;
          return `<option value="${id}">${id}</option>`;
        }).join('')
      : '<option value="">No models</option>';
    setStatus(list.length ? '' : 'No models found. Load one in LM Studio.');
  } catch (e) {
    setStatus('Cannot reach LM Studio at 127.0.0.1:1234', true);
    modelSelect.innerHTML = '<option value="">Server offline?</option>';
  }
}

function renderMath(el) {
  if (typeof renderMathInElement !== 'undefined' && el) {
    try {
      renderMathInElement(el, {
        delimiters: [
          { left: '\\[', right: '\\]', display: true },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
      });
    } catch (_) {}
  }
}

function appendMessage(role, content, isStreaming = false) {
  const div = document.createElement('div');
  div.className = `message ${role}` + (isStreaming ? ' streaming' : '');
  const formatted = isStreaming ? escapeHtml(content) : formatCodeBlocks(content);
  div.innerHTML = `
    <div class="role">${role}</div>
    <div class="content">${formatted}</div>
    <button type="button" class="copy-btn message-copy-btn" aria-label="Copy message">⎘</button>
  `;
  chatContainer.appendChild(div);
  if (!isStreaming) renderMath(div.querySelector('.content'));
  chatContainer.scrollTop = chatContainer.scrollHeight;
  return div;
}

function updateStreamMessage(div, content) {
  const contentEl = div.querySelector('.content');
  if (contentEl) contentEl.textContent = content;
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

function finishStreamMessage(div) {
  div.classList.remove('streaming');
  const contentEl = div.querySelector('.content');
  if (contentEl) {
    contentEl.innerHTML = formatCodeBlocks(contentEl.textContent);
    renderMath(contentEl);
  }
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

async function sendChatStream(model, messages, signal) {
  const res = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      max_tokens: 2048,
    }),
    signal,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(t || `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buffer = '';
  let assistantDiv = null;
  let content = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += dec.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            const delta = j.choices?.[0]?.delta?.content;
            if (delta != null) {
              if (!assistantDiv) {
                assistantDiv = appendMessage('assistant', '', true);
              }
              content += delta;
              updateStreamMessage(assistantDiv, content);
            }
          } catch (_) {}
        }
      }
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      // Stopped by user; keep content so far
    } else {
      throw err;
    }
  }

  if (assistantDiv) finishStreamMessage(assistantDiv);
  return content;
}

async function sendMessage() {
  const model = modelSelect.value?.trim();
  const text = userInput.value?.trim();
  if (!model) {
    setStatus('Select a model first.', true);
    return;
  }
  if (!text) return;

  userInput.value = '';

  // Reload from storage so we always send with full conversation history
  await loadFromStorage();

  const isNewChat = currentChatId === null;
  let chat = isNewChat ? null : chats.find((c) => c.id === currentChatId);

  if (isNewChat || !chat) {
    const id = generateId();
    const name = chatTitleFromFirstMessage(text);
    chat = {
      id,
      name,
      messages: [],
      createdAt: Date.now(),
    };
    chats.push(chat);
    currentChatId = id;
    renderSidebar();
  }

  chat.messages.push({ role: 'user', content: text });
  appendMessage('user', text);

  sendBtn.classList.add('hidden');
  stopBtn.classList.remove('hidden');
  setStatus('Streaming…');

  currentAbortController = new AbortController();
  const signal = currentAbortController.signal;

  // Build API payload: full conversation history (memory context) so the model remembers
  const history = chat.messages.map((m) => ({ role: m.role, content: m.content }));
  const trimmed = history.length > MAX_CONTEXT_MESSAGES
    ? history.slice(-MAX_CONTEXT_MESSAGES)
    : history;
  const apiMessages = [
    { role: 'system', content: SYSTEM_CONTEXT_PROMPT },
    ...trimmed,
  ];

  try {
    const assistantContent = await sendChatStream(model, apiMessages, signal);
    chat.messages.push({ role: 'assistant', content: assistantContent });
    if (isNewChat) {
      chat.name = chatTitleFromFirstMessage(chat.messages[0].content);
      renderSidebar();
    }
    await saveToStorage();
    setStatus('');
  } catch (e) {
    if (e.name !== 'AbortError') {
      setStatus(e.message || 'Request failed', true);
      appendMessage('assistant', `Error: ${e.message}`);
      chat.messages.push({ role: 'assistant', content: `Error: ${e.message}` });
      await saveToStorage();
    } else {
      setStatus('Stopped.');
    }
  } finally {
    sendBtn.classList.remove('hidden');
    stopBtn.classList.add('hidden');
    currentAbortController = null;
  }
}

function copyToClipboard(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    const label = btn.textContent;
    btn.textContent = 'Copied!';
    btn.classList.add('copied');
    setTimeout(() => {
      btn.textContent = label;
      btn.classList.remove('copied');
    }, 1500);
  }).catch(() => {});
}

chatContainer.addEventListener('click', (e) => {
  const codeBtn = e.target.closest('.code-copy-btn');
  if (codeBtn) {
    const wrap = codeBtn.closest('.code-block-wrap');
    const code = wrap?.querySelector('pre code');
    if (code) copyToClipboard(code.textContent, codeBtn);
    return;
  }
  const msgBtn = e.target.closest('.message-copy-btn');
  if (msgBtn) {
    const msg = msgBtn.closest('.message');
    const content = msg?.querySelector('.content');
    if (content) copyToClipboard(content.textContent, msgBtn);
  }
});

newChatBtn.addEventListener('click', newChat);
modelSelect.addEventListener('change', () => setStatus(''));
userInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});
sendBtn.addEventListener('click', sendMessage);

stopBtn.addEventListener('click', () => {
  if (currentAbortController) currentAbortController.abort();
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.chat-menu') && !e.target.closest('.chat-menu-btn')) closeAllChatMenus();
});

(async function init() {
  await loadFromStorage();
  renderSidebar();
  if (currentChatId) {
    const chat = chats.find((c) => c.id === currentChatId);
    if (chat) renderMessages(chat.messages);
  }
  await fetchModels();
})();
