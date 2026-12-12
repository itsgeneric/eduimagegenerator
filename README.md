# Lumen: see it, get it, remember it

**Live demo: [edu.anirudhr.tech](https://edu.anirudhr.tech)** · All demos: [anirudhr.tech](https://anirudhr.tech) · Research and CV: [anirudhr.me](https://anirudhr.me)

Pick any school topic and get, in one place:

- labelled diagrams, each with its source;
- an explanation pitched at your grade;
- a concept map, flashcards and a quick quiz;
- a printable worksheet.

This is version 2 of my 2025 *Educational Diagram Finder*. The original Flask app (accounts, roles, SerpAPI search, Llama captions) is kept in [`v1/`](v1/).

## Features

- **Syllabus browser.** Grades 5 to 10, Science and Social Studies subjects, about 620 topics (`data/topics.json`, from v1). Free-text search works for any topic.
- **Diagrams from three sources:**
  - *Web*: Google Images through SerpAPI (v1's source), now with safe search always on;
  - *Openly licensed*: Wikimedia Commons, with licence and author shown and English diagrams preferred;
  - *AI illustration*: a FLUX image generated on demand, marked as AI-generated and drawn without labels, since image models get text wrong.
- **Explanation for your grade.** Streamed as it is written, in five sections:
  - In one line;
  - The big idea;
  - Reading the diagram (what each part shows);
  - In real life;
  - Watch out (a common mistake).
  
  It is written in second person, as in v1's captions.
- **Concept map.** The LLM proposes nodes and relations, and they are drawn as a draggable force-directed map.
- **Flashcards** (flip, shuffle) and a **5-question quiz** with explanations, a score and confetti.
- **Teacher tools:**
  - a one-click printable worksheet: diagram, key terms, explanation, quiz, a space to write, and an answer key on a separate page;
  - custom topics, which replace v1's "teacher approved" prompts and are saved in the browser.
- **Built for a public demo:**
  - every result is cached for 7 days;
  - per-IP rate limits;
  - daily caps on LLM and image calls, and a monthly SerpAPI cap (the free plan allows 100 searches a month). Once the cap is reached, web search falls back to Wikimedia Commons automatically.
- **Study controls:** **Simpler** and **Deeper** re-explain the topic two grades down or up; **Read aloud** uses the browser's speech engine; one-click copy; full-size and download buttons for diagrams and illustrations.
- **Discovery:** **Surprise me** on the home page, plus **Next topic** and **Random** on every topic page.
- **Interface:** light and dark themes, mobile layout, shareable links (`#/t/Grade 6/Science/Water cycle`), and arrow keys to step through diagrams.

## Stack

Python 3.12 · FastAPI · httpx · server-sent events. The front end is vanilla HTML/CSS/JS with no build step. Together AI provides the LLM (DeepSeek V4.1 Flash in the live demo) and images (FLUX.2 pro); any OpenAI-compatible API works. Docker is used for deployment.

## Run it

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
export TOGETHER_API_KEY=...     # explanations, study tools, illustrations
export SERP_API_KEY=...         # optional: web diagrams (otherwise Wikimedia Commons)
uvicorn app.main:app --reload
```

| Variable | Default | Purpose |
|---|---|---|
| `TOGETHER_API_KEY` / `LLM_API_KEY` | none | LLM and image API key |
| `LLM_BASE_URL` | `https://api.together.xyz/v1` | Any OpenAI-compatible endpoint |
| `LLM_MODEL` / `IMAGE_MODEL` | DeepSeek V4.1 Flash / FLUX.1 schnell (the demo uses FLUX.2 pro) | Models |
| `LLM_EXTRA` | none | JSON merged into every request, e.g. `{"reasoning":{"enabled":false}}` |
| `SERP_API_KEY` | none | Google Images via SerpAPI |
| `SERP_MONTHLY_CAP` | `90` | Stay inside SerpAPI's free plan |
| `LLM_DAILY_CAP` / `IMAGE_DAILY_CAP` | `2000` / `60` | Daily limits |

To develop the front end without keys, run `uvicorn tests.mock_llm:app --port 8775` and set `LLM_BASE_URL=http://127.0.0.1:8775/v1 LLM_API_KEY=test`.

## Tests

```bash
pip install pytest && pytest -q
```
