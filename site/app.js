(() => {
  'use strict';

  const NOTES_BASE = '../notes/';
  const STORAGE_KEY = 'mybook-status-v1';

  const state = {
    notes: [],
    allQuestions: [],
    quiz: null,
    currentNote: null,
  };

  // ---------- 状態管理（localStorage） ----------

  function getAllStatuses() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function getStatus(id) {
    return getAllStatuses()[id] || null;
  }

  function setStatus(id, status) {
    const all = getAllStatuses();
    if (status) {
      all[id] = status;
    } else {
      delete all[id];
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  }

  function questionId(q) {
    return `${q.sourceFile}::${q.question}`;
  }

  function applyStatusFilter(questions, filter) {
    const statuses = getAllStatuses();
    return questions.filter(q => {
      const s = statuses[questionId(q)] || null;
      switch (filter) {
        case 'untagged': return s === null;
        case 'understood': return s === 'understood';
        case 'deleted': return s === 'deleted';
        case 'not-deleted': return s !== 'deleted';
        case 'all':
        default: return true;
      }
    });
  }

  function getStatusCounts(questions) {
    const statuses = getAllStatuses();
    const c = { understood: 0, deleted: 0, untagged: 0 };
    for (const q of questions) {
      const s = statuses[questionId(q)];
      if (s === 'understood') c.understood++;
      else if (s === 'deleted') c.deleted++;
      else c.untagged++;
    }
    return c;
  }

  // ---------- パース ----------

  function parseMarkdown(text, filename) {
    const fm = parseFrontmatter(text);
    const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
    const questions = parseQuestions(body);
    const explainMatch = body.match(/##\s*解説\s*\n([\s\S]*?)(?=\n##\s|\n*$)/);
    const explanation = explainMatch ? explainMatch[1].trim() : '';
    return {
      file: filename,
      title: fm.title || filename.replace(/\.md$/, ''),
      tags: fm.tags || [],
      date: fm.date || '',
      explanation,
      questions,
    };
  }

  function parseFrontmatter(text) {
    const m = text.match(/^---\n([\s\S]*?)\n---/);
    if (!m) return {};
    const result = {};
    for (const line of m[1].split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim();
      let value = line.slice(idx + 1).trim();
      if (value.startsWith('[') && value.endsWith(']')) {
        value = value.slice(1, -1).split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      } else {
        value = value.replace(/^["']|["']$/g, '');
      }
      result[key] = value;
    }
    return result;
  }

  function parseQuestions(body) {
    const questions = [];
    const blocks = body.split(/^### Q\d+\.\s*/m).slice(1);
    const titles = [...body.matchAll(/^### Q(\d+)\.\s*(.+)$/gm)];

    for (let i = 0; i < blocks.length; i++) {
      const title = titles[i] ? titles[i][2].trim() : '';
      const block = blocks[i];

      const choiceMatch = {
        A: block.match(/^[-*]\s*A[)）]\s*(.+)$/m),
        B: block.match(/^[-*]\s*B[)）]\s*(.+)$/m),
        C: block.match(/^[-*]\s*C[)）]\s*(.+)$/m),
        D: block.match(/^[-*]\s*D[)）]\s*(.+)$/m),
      };
      if (!choiceMatch.A || !choiceMatch.B || !choiceMatch.C || !choiceMatch.D) continue;

      const answerMatch = block.match(/\*\*正解\*\*[:：]\s*([ABCD])/);
      if (!answerMatch) continue;

      const explMatch = block.match(/\*\*解説\*\*[:：]\s*([\s\S]+?)(?=\n###|\n---|\n*$)/);
      const explanation = explMatch ? explMatch[1].trim() : '';

      questions.push({
        question: title,
        choices: {
          A: choiceMatch.A[1].trim(),
          B: choiceMatch.B[1].trim(),
          C: choiceMatch.C[1].trim(),
          D: choiceMatch.D[1].trim(),
        },
        answer: answerMatch[1],
        explanation,
      });
    }
    return questions;
  }

  // ---------- 簡易 Markdown レンダラ（解説部のみ） ----------

  function renderMarkdown(md) {
    if (!md) return '';
    let html = escapeHtml(md);

    // コードブロック ```lang\n...\n```
    html = html.replace(/```(\w*)\n([\s\S]*?)\n```/g, (_, lang, code) => {
      return `<pre><code>${code}</code></pre>`;
    });

    // 見出し
    html = html.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^##\s+(.+)$/gm, '<h2>$1</h2>');

    // テーブル（| a | b | + | --- | --- | + 行）
    html = html.replace(/((?:^\|.*\|\n)+)/gm, (block) => {
      const rows = block.trim().split('\n').map(r => r.trim());
      if (rows.length < 2 || !/^\|[\s:|-]+\|$/.test(rows[1])) return block;
      const head = rows[0].slice(1, -1).split('|').map(c => `<th>${c.trim()}</th>`).join('');
      const body = rows.slice(2).map(r => {
        const cells = r.slice(1, -1).split('|').map(c => `<td>${c.trim()}</td>`).join('');
        return `<tr>${cells}</tr>`;
      }).join('');
      return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    });

    // インラインコード
    html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');

    // 強調
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

    // リスト
    html = html.replace(/((?:^[-*]\s+.+(?:\n|$))+)/gm, (match) => {
      const items = match.trim().split('\n').map(l => l.replace(/^[-*]\s+/, ''));
      return '<ul>' + items.map(i => `<li>${i}</li>`).join('') + '</ul>';
    });

    // 段落化
    const blocks = html.split(/\n\n+/);
    html = blocks.map(b => {
      const t = b.trim();
      if (!t) return '';
      if (/^<(h[1-6]|ul|ol|pre|table|blockquote|p)/.test(t)) return t;
      return `<p>${t.replace(/\n/g, '<br>')}</p>`;
    }).join('\n');

    return html;
  }

  // ---------- データ読み込み ----------

  async function loadNotes() {
    try {
      const res = await fetch(NOTES_BASE + 'index.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('index.json not found');
      const data = await res.json();
      const list = data.notes || [];

      const loaded = await Promise.all(list.map(async (meta) => {
        try {
          const r = await fetch(NOTES_BASE + meta.file, { cache: 'no-store' });
          if (!r.ok) return null;
          const text = await r.text();
          const parsed = parseMarkdown(text, meta.file);
          return { ...meta, ...parsed };
        } catch {
          return null;
        }
      }));

      state.notes = loaded.filter(Boolean);
      state.allQuestions = [];
      for (const note of state.notes) {
        for (const q of note.questions) {
          state.allQuestions.push({
            ...q,
            sourceTitle: note.title,
            sourceFile: note.file,
            tags: note.tags,
            date: note.date,
          });
        }
      }
    } catch (e) {
      console.error(e);
      state.notes = [];
      state.allQuestions = [];
    }
  }

  // ---------- 共通UI ----------

  function $(id) { return document.getElementById(id); }

  function showScreen(name) {
    for (const id of ['screen-start', 'screen-quiz', 'screen-result', 'screen-list', 'screen-note']) {
      $(id).classList.toggle('hidden', id !== name);
    }
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  function buildTagOptions(selectEl) {
    const tagSet = new Set();
    state.notes.forEach(n => (n.tags || []).forEach(t => tagSet.add(t)));
    selectEl.innerHTML = '<option value="">全て</option>' +
      [...tagSet].sort().map(t => `<option value="${escapeAttr(t)}">${escapeHtml(t)}</option>`).join('');
  }

  // ---------- スタート画面 ----------

  function renderStart() {
    const totalQ = state.allQuestions.length;
    const totalNotes = state.notes.length;

    if (totalQ === 0) {
      $('stats').innerHTML = `
        <div class="empty-state">
          <p>📭 まだノートがありません。</p>
          <p>Claude Code のセッション内で <code>mybook --add</code> を実行すると<br>ここに問題が登録されます。</p>
        </div>
      `;
      $('btn-start').disabled = true;
      $('btn-list').disabled = true;
      return;
    }

    const counts = getStatusCounts(state.allQuestions);
    $('stats').innerHTML = `
      ノート <strong>${totalNotes}</strong> 件 / 問題 <strong>${totalQ}</strong> 問
      <div class="status-summary">
        <span class="badge untagged">未マーク ${counts.untagged}</span>
        <span class="badge understood">✅ 理解済み ${counts.understood}</span>
        <span class="badge deleted">🗑️ 削除済み ${counts.deleted}</span>
      </div>
    `;

    buildTagOptions($('filter-tag'));

    // ノート一覧（クリックで詳細）
    const ul = $('note-list');
    ul.innerHTML = state.notes
      .slice()
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .map(n => {
        const tagText = (n.tags || []).length ? ` [${n.tags.join(', ')}]` : '';
        return `<li><a class="note-link" data-file="${escapeAttr(n.file)}">
          <span class="note-link-title">${escapeHtml(n.title)}</span>
          <span class="note-link-meta">${n.questions.length}問${escapeHtml(tagText)} · ${escapeHtml(n.date)} · ${escapeHtml(n.file)}</span>
        </a></li>`;
      })
      .join('') || '<li>(なし)</li>';

    ul.querySelectorAll('.note-link').forEach(a => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        openNoteDetail(a.dataset.file);
      });
    });
  }

  // ---------- クイズ ----------

  function startQuiz() {
    const tag = $('filter-tag').value;
    const status = $('filter-status').value;
    const mode = $('quiz-mode').value;

    let pool = state.allQuestions.slice();
    pool = applyStatusFilter(pool, status);
    if (tag) pool = pool.filter(q => (q.tags || []).includes(tag));
    if (pool.length === 0) {
      alert('該当する問題がありません。出題対象やタグの絞り込みを変更してください。');
      return;
    }

    if (mode === 'random') {
      pool = shuffle(pool);
    } else if (mode === 'newest') {
      pool.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    }

    state.quiz = { questions: pool, current: 0, answers: [] };
    showScreen('screen-quiz');
    renderQuestion();
  }

  function renderQuestion() {
    const q = state.quiz.questions[state.quiz.current];
    $('progress').textContent = `Q${state.quiz.current + 1} / ${state.quiz.questions.length}`;
    $('source-tag').textContent = q.sourceTitle || '';
    $('question-text').textContent = q.question;

    const choicesEl = $('choices');
    choicesEl.innerHTML = '';

    const order = shuffle(['A', 'B', 'C', 'D']);
    for (const key of order) {
      const btn = document.createElement('button');
      btn.className = 'choice';
      btn.dataset.key = key;
      btn.innerHTML = `<span class="label">${key}</span><span class="text">${escapeHtml(q.choices[key])}</span>`;
      btn.addEventListener('click', () => onAnswer(key));
      choicesEl.appendChild(btn);
    }

    $('result').classList.add('hidden');
  }

  function onAnswer(key) {
    const q = state.quiz.questions[state.quiz.current];
    const isCorrect = key === q.answer;

    state.quiz.answers.push({ question: q, userAnswer: key, isCorrect });

    document.querySelectorAll('.choice').forEach(btn => {
      btn.disabled = true;
      const k = btn.dataset.key;
      if (k === q.answer) btn.classList.add('correct');
      else if (k === key) btn.classList.add('wrong');
    });

    const res = $('result');
    res.classList.remove('hidden');
    const mark = $('result-mark');
    mark.textContent = isCorrect ? '✅ 正解！' : '❌ 不正解';
    mark.className = 'result-mark ' + (isCorrect ? 'correct' : 'wrong');
    $('user-answer').textContent = `${key}) ${q.choices[key]}`;
    $('correct-answer').textContent = `${q.answer}) ${q.choices[q.answer]}`;
    $('explanation-text').textContent = q.explanation || '(解説なし)';

    // ステータスチェックボックスを反映
    refreshQuizStatusCheckboxes();

    const isLast = state.quiz.current === state.quiz.questions.length - 1;
    $('btn-next').textContent = isLast ? '結果を見る' : '次の問題';
  }

  function refreshQuizStatusCheckboxes() {
    const q = state.quiz.questions[state.quiz.current];
    const status = getStatus(questionId(q));
    $('chk-understood').checked = status === 'understood';
    $('chk-deleted').checked = status === 'deleted';
  }

  function nextQuestion() {
    state.quiz.current++;
    if (state.quiz.current >= state.quiz.questions.length) {
      renderResult();
    } else {
      renderQuestion();
    }
  }

  function renderResult() {
    showScreen('screen-result');
    const correct = state.quiz.answers.filter(a => a.isCorrect).length;
    const total = state.quiz.answers.length;
    const rate = total ? Math.round((correct / total) * 100) : 0;

    $('score-value').textContent = correct;
    $('score-total').textContent = total;
    $('score-rate').textContent = `${rate}%`;

    const ul = $('review-list');
    ul.innerHTML = state.quiz.answers.map((a, i) => {
      const cls = a.isCorrect ? 'correct' : 'wrong';
      const mark = a.isCorrect ? '○' : '×';
      return `<li class="${cls}"><span class="mark">${mark}</span><span class="q">Q${i + 1}. ${escapeHtml(a.question.question)}</span></li>`;
    }).join('');
  }

  // ---------- 問題一覧 ----------

  function renderList() {
    const status = $('list-filter-status').value;
    const tag = $('list-filter-tag').value;

    let items = state.allQuestions.slice();
    items = applyStatusFilter(items, status);
    if (tag) items = items.filter(q => (q.tags || []).includes(tag));

    const allCounts = getStatusCounts(state.allQuestions);
    $('list-stats').innerHTML = `
      全 <strong>${state.allQuestions.length}</strong> 問 · 表示 <strong>${items.length}</strong> 問
      <div class="status-summary">
        <span class="badge untagged">未マーク ${allCounts.untagged}</span>
        <span class="badge understood">✅ 理解済み ${allCounts.understood}</span>
        <span class="badge deleted">🗑️ 削除済み ${allCounts.deleted}</span>
      </div>
    `;

    const wrap = $('list-items');
    wrap.innerHTML = '';

    if (items.length === 0) {
      wrap.innerHTML = '<div class="empty-state">該当する問題がありません</div>';
      return;
    }

    items.forEach((q) => {
      wrap.appendChild(buildListItem(q));
    });
  }

  function buildListItem(q) {
    const id = questionId(q);
    const status = getStatus(id);
    const item = document.createElement('div');
    item.className = 'list-item' + (status === 'understood' ? ' understood' : status === 'deleted' ? ' deleted' : '');

    const icon = status === 'understood' ? '✅' : status === 'deleted' ? '🗑️' : '─';
    const tagText = (q.tags || []).length ? `[${q.tags.join(', ')}]` : '';

    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <span class="status-icon">${icon}</span>
      <span class="list-question">${escapeHtml(q.question)}</span>
      <span class="list-tags">${escapeHtml(tagText)}</span>
    `;

    const detail = document.createElement('div');
    detail.className = 'list-detail hidden';
    detail.innerHTML = `
      <div class="list-source">
        Source: <a class="link-to-note" data-file="${escapeAttr(q.sourceFile)}">${escapeHtml(q.sourceTitle)}</a>
        <span style="margin-left:6px;">(${escapeHtml(q.sourceFile)})</span>
      </div>
      <div class="list-choices">
        ${['A','B','C','D'].map(k => `
          <div class="list-choice ${k === q.answer ? 'correct' : ''}">${k}) ${escapeHtml(q.choices[k])}${k === q.answer ? ' ✓' : ''}</div>
        `).join('')}
      </div>
      <div class="list-explanation">${escapeHtml(q.explanation || '(解説なし)')}</div>
      <div class="list-actions">
        <label><input type="checkbox" class="chk-u" ${status === 'understood' ? 'checked' : ''}> ✅ 理解した</label>
        <label><input type="checkbox" class="chk-d" ${status === 'deleted' ? 'checked' : ''}> 🗑️ 削除</label>
      </div>
    `;

    row.addEventListener('click', () => {
      detail.classList.toggle('hidden');
    });

    detail.querySelector('.chk-u').addEventListener('change', (e) => {
      e.stopPropagation();
      setStatus(id, e.target.checked ? 'understood' : null);
      renderList();
    });
    detail.querySelector('.chk-d').addEventListener('change', (e) => {
      e.stopPropagation();
      setStatus(id, e.target.checked ? 'deleted' : null);
      renderList();
    });
    detail.querySelector('.link-to-note').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openNoteDetail(q.sourceFile);
    });

    item.appendChild(row);
    item.appendChild(detail);
    return item;
  }

  // ---------- ノート詳細 ----------

  function openNoteDetail(file) {
    const note = state.notes.find(n => n.file === file);
    if (!note) {
      alert('ノートが見つかりません: ' + file);
      return;
    }
    state.currentNote = note;
    showScreen('screen-note');
    renderNoteDetail();
  }

  function renderNoteDetail() {
    const note = state.currentNote;
    if (!note) return;

    const tagPills = (note.tags || []).map(t => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('');
    $('note-meta').innerHTML = `
      <div class="note-title">${escapeHtml(note.title)}</div>
      <div class="note-meta-line">
        ${escapeHtml(note.date)} · ${escapeHtml(note.file)} · ${note.questions.length}問
        ${tagPills ? `<span class="note-meta-tags">${tagPills}</span>` : ''}
      </div>
    `;

    $('note-explanation').innerHTML = note.explanation
      ? renderMarkdown(note.explanation)
      : '<p style="color:var(--text-dim);">（解説なし）</p>';

    const wrap = $('note-questions');
    wrap.innerHTML = '';

    note.questions.forEach((rawQ, idx) => {
      // sourceFile などを補完
      const q = { ...rawQ, sourceFile: note.file, sourceTitle: note.title, tags: note.tags, date: note.date };
      const id = questionId(q);
      const status = getStatus(id);
      const div = document.createElement('div');
      div.className = 'note-question' + (status === 'understood' ? ' understood' : status === 'deleted' ? ' deleted' : '');
      div.innerHTML = `
        <div class="nq-title">Q${idx + 1}. ${escapeHtml(q.question)}</div>
        <div class="list-choices">
          ${['A','B','C','D'].map(k => `
            <div class="list-choice ${k === q.answer ? 'correct' : ''}">${k}) ${escapeHtml(q.choices[k])}${k === q.answer ? ' ✓' : ''}</div>
          `).join('')}
        </div>
        <div class="list-explanation">${escapeHtml(q.explanation || '(解説なし)')}</div>
        <div class="list-actions">
          <label><input type="checkbox" class="nq-u" ${status === 'understood' ? 'checked' : ''}> ✅ 理解した</label>
          <label><input type="checkbox" class="nq-d" ${status === 'deleted' ? 'checked' : ''}> 🗑️ 削除</label>
        </div>
      `;
      div.querySelector('.nq-u').addEventListener('change', (e) => {
        setStatus(id, e.target.checked ? 'understood' : null);
        renderNoteDetail();
      });
      div.querySelector('.nq-d').addEventListener('change', (e) => {
        setStatus(id, e.target.checked ? 'deleted' : null);
        renderNoteDetail();
      });
      wrap.appendChild(div);
    });
  }

  // ---------- ユーティリティ ----------

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function escapeHtml(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(s) { return escapeHtml(s); }

  // ---------- 初期化 ----------

  async function init() {
    await loadNotes();
    renderStart();
    showScreen('screen-start');

    // スタート
    $('btn-start').addEventListener('click', startQuiz);
    $('btn-list').addEventListener('click', () => {
      buildTagOptions($('list-filter-tag'));
      renderList();
      showScreen('screen-list');
    });

    // クイズ
    $('btn-next').addEventListener('click', nextQuestion);
    $('chk-understood').addEventListener('change', (e) => {
      const q = state.quiz.questions[state.quiz.current];
      setStatus(questionId(q), e.target.checked ? 'understood' : null);
      refreshQuizStatusCheckboxes();
    });
    $('chk-deleted').addEventListener('change', (e) => {
      const q = state.quiz.questions[state.quiz.current];
      setStatus(questionId(q), e.target.checked ? 'deleted' : null);
      refreshQuizStatusCheckboxes();
    });

    // 結果
    $('btn-retry').addEventListener('click', startQuiz);
    $('btn-home').addEventListener('click', () => {
      renderStart();
      showScreen('screen-start');
    });

    // 一覧フィルタ
    $('list-filter-status').addEventListener('change', renderList);
    $('list-filter-tag').addEventListener('change', renderList);

    // 戻るボタン（一覧 / ノート詳細）
    document.querySelectorAll('[data-back]').forEach(btn => {
      btn.addEventListener('click', () => {
        renderStart();
        showScreen(btn.dataset.back);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
