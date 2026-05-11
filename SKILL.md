---
user-invocable: true
name: mybook
description: |
  Claude Code セッションで行った作業を「一般化された解説 + 4択クイズ」として記録し、
  ローカルのクイズサイトで反復学習するための記録帳・問題集スキル。
  `mybook --add` で記録、`mybook --open` でクイズサイトを起動する。
  「mybook」「マイブック」「記録帳」「問題集に追加」「クイズサイト開いて」で発動。
metadata:
  version: "1.0"
  tags: learning, quiz, workflow
---

# mybook — 自分の記録帳・問題集

> 動かしただけで終わらせない。  
> セッションの作業を「一般化された解説 + 4択問題」に変換して、後から自分で何度でも復習する。

---

## 引数

```
mybook --add      # 今のセッションの作業を記録（解説 + 4択問題のMD生成）
mybook --open     # ローカルサーバーを起動してクイズサイトをブラウザで開く
```

引数なしで呼ばれた場合は、何をしたいかユーザーに確認する（`--add` か `--open` か）。

> `--open` / `--stop` はターミナルからも実行可能（CLI: `~/.claude/skills/mybook/bin/mybook`、
> `~/Library/pnpm/mybook` 経由で PATH 解決）。`--add` のみ会話履歴抽出が必要なため Claude Code セッション専用。

---

## 構成

このスキルは「**配布物（スキル本体）**」と「**実行時データ**」の 2 ディレクトリに分かれる。
配布時はスキル本体のみ配られ、実行時データはセットアップ処理で自動生成される。

```
~/.claude/skills/mybook/
├── SKILL.md
└── site/                    # クイズサイトのテンプレート（読み取り専用扱い）
    ├── index.html
    ├── app.js
    └── style.css

~/.claude/mybook/             # 実行時データ（セットアップで自動生成）
├── notes/
│   ├── {YYYY-MM-DD}-{NNN}-<slug>.md
│   └── index.json           # 全ノートのメタ情報（サイトが読む）
└── site/                    # スキル本体から同期されたコピー
    ├── index.html
    ├── app.js
    └── style.css
```

---

## セットアップ（`--add` / `--open` どちらの実行でも、最初に必ず実行する）

スキル本体から実行時データディレクトリへサイトを同期し、必要なディレクトリ・ファイルを作成する。
**冪等な処理** なので毎回先頭で実行してよい。初回起動時はこれだけでサイトが使える状態になる。

```bash
SKILL_DIR="$HOME/.claude/skills/mybook"
DATA_DIR="$HOME/.claude/mybook"

mkdir -p "$DATA_DIR/notes" "$DATA_DIR/site"

# サイトのテンプレートを毎回スキル本体から同期する（バージョン更新追従）
cp -R "$SKILL_DIR/site/." "$DATA_DIR/site/"

# index.json が無ければ空で初期化
[ -f "$DATA_DIR/notes/index.json" ] || echo '{"notes": []}' > "$DATA_DIR/notes/index.json"
```

- ユーザーが `~/.claude/mybook/site/` を直接編集しても、毎回スキル本体側の内容で上書きされる。サイトをカスタマイズしたい場合は `~/.claude/skills/mybook/site/` のほうを編集する
- `notes/` 配下のユーザーデータには触れない

---

## `--add` の実行フロー

> **先に「セットアップ」セクションのコマンドを必ず実行してから、以下のフローに入る。**

### 1. セッション内容の抽出（メインコンテキストでのみ可能）

このセッションのやり取り全体から以下を読み取り、構造化する。サブエージェントには会話履歴が見えないので、ここでメインが抽出する必要がある。

- 何を作った / 直した / 設定した（事実）
- どのような技術・概念を扱ったか（学ぶべきポイント）
- ハマった箇所、誤解しやすい挙動、判断の分岐
- 解決策の代替案、なぜそのアプローチを選んだか

### 2. トピック分割の判断

抽出した内容を眺めて、**学習単位として独立しているトピックがあれば分割する**。

分割の目安:
- 扱った技術領域が異なる（例: 認証ミドルウェアの仕組み / DBスキーマ設計 → 別ファイル）
- 出題したい問題が 6 問を超えそう
- 1つのトピックにまとめると焦点がぼやける

分割しない方がよい場合:
- セッションが小さく、論理的に一つの主題
- 問題数が 3〜5 問で収まる

### 3. ノート MD の生成

各トピックごとに 1 ファイル。ファイル名:

```
~/.claude/mybook/notes/{YYYY-MM-DD}-{NNN}-{slug}.md
```

- `YYYY-MM-DD`: 今日の日付
- `NNN`: その日の連番（3桁）。`ls notes/{YYYY-MM-DD}-*.md` の最大番号 + 1
- `slug`: ローマ字 or 英語の短いスラッグ（kebab-case）

#### MD テンプレート

```markdown
---
title: {日本語のトピック名}
slug: {slug}
tags: [{関連技術タグを 1〜4 個}]
date: {YYYY-MM-DD}
---

# {トピック名}

## 解説

{プロジェクト固有の名前・パス・固有名詞は一般化して書く。
 「なぜそう動くのか」「他の選択肢と何が違うのか」を中心に解説する。
 専門用語には平易な補足を添える。コードを貼る場合は最小スニペット + 注釈。}

## 4択問題

### Q1. {問題文}

- A) {選択肢}
- B) {選択肢}
- C) {選択肢}
- D) {選択肢}

**正解**: {A/B/C/D}

**解説**: {なぜその答えが正解か。他の選択肢が誤りな理由を 1〜2 個触れる。}

### Q2. ...

（以下、3〜6問）
```

#### 問題作成のルール

1. **問題文は一般化する**: プロジェクト固有のファイル名・関数名は登場させない。技術概念に置き換える
2. **選択肢の質**: 正解以外も「もっともらしい誤答」にする。明らかにおかしい選択肢で水増ししない
3. **正解の位置をランダム化する**: 機械的に A→B→C→D の順に並べてはいけない。Q1=A, Q2=B, Q3=C, Q4=D のような規則的な配置になりがちだが、必ず**ランダムにシャッフル**する（例: B, D, A, C / C, A, D, B など）。同じファイル内で A/B/C/D が均等に出ることが目安。問題を書き終えたら最後に「正解列が単調増加していないか」を必ず見直す
4. **解説必須**: なぜその答えなのかを必ず書く。他の選択肢が誤りな理由も触れる
5. **問題数**: 1ファイルあたり 3〜6 問。少なくとも 3 問は出す

### 4. `index.json` の更新

`~/.claude/mybook/notes/index.json` を再生成する（既存があれば上書き）。

```bash
# 全 .md を走査して JSON を生成する Python ワンライナーで実行する
python3 - <<'PY'
import os, json, re, pathlib

notes_dir = pathlib.Path.home() / ".claude" / "mybook" / "notes"
notes = []
for md in sorted(notes_dir.glob("*.md")):
    text = md.read_text(encoding="utf-8")
    # frontmatter 抽出
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    meta = {}
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
    # 問題数カウント
    q_count = len(re.findall(r"^### Q\d+\.", text, re.M))
    # tags は [a, b] 形式
    tags = []
    if "tags" in meta:
        tags = [t.strip().strip('"').strip("'") for t in meta["tags"].strip("[]").split(",") if t.strip()]
    notes.append({
        "file": md.name,
        "title": meta.get("title", md.stem),
        "tags": tags,
        "date": meta.get("date", ""),
        "questionCount": q_count,
    })

out = notes_dir / "index.json"
out.write_text(json.dumps({"notes": notes}, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"updated: {out} ({len(notes)} notes)")
PY
```

### 5. ユーザーへ報告

```
📚 mybook に追加しました

- {NNN}_{slug}.md  ({問題数} 問)
- ...

タグ: {全タグの集合}
保存先: ~/.claude/mybook/notes/

クイズで復習: mybook --open
```

---

## `--open` の実行フロー

> **先に「セットアップ」セクションのコマンドを必ず実行してから、以下のフローに入る。**

### 1. ローカルサーバー起動（既に起動済みならスキップ）

ポート: `8765`（固定）。サーバーのルートは `~/.claude/mybook/`（site と notes の両方にアクセスできるよう親ディレクトリをルートにする）。

```bash
PORT=8765
ROOT="$HOME/.claude/mybook"

if lsof -ti:$PORT > /dev/null 2>&1; then
  echo "サーバーは既に起動中です (port $PORT)"
else
  cd "$ROOT" && nohup python3 -m http.server $PORT --bind 127.0.0.1 > /tmp/mybook-server.log 2>&1 &
  sleep 1
  echo "サーバーを起動しました (port $PORT)"
fi
```

### 2. ブラウザでオープン

```bash
open "http://localhost:8765/site/"
```

### 3. 報告

```
🎯 クイズサイトを開きました
URL: http://localhost:8765/site/
ノート数: {N} / 問題数: {M}

サーバー停止: lsof -ti:8765 | xargs kill
```

`index.json` を読んで件数を取得してから報告する。

---

## ルール

1. **解説は一般化**: プロジェクト固有の固有名詞・パス・社内用語を残さない。読み返したときに別案件にも応用できる粒度で書く
2. **問題は理解の確認**: 暗記クイズではなく「仕組みを理解していれば解ける」問題にする
3. **空ファイル禁止**: 問題が 3 問未満になりそうなトピックは独立させず、他と統合する
4. **上書き禁止**: 同名ファイルがあっても上書きしない（連番でユニーク化）
5. **`index.json` は毎回再生成**: 部分更新ではなく `notes/*.md` を全走査して作り直す
6. **サーバーは多重起動しない**: `lsof` でポート確認してから起動する
