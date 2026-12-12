"""Lumen: diagrams, explanations, concept maps, flashcards and quizzes for any school topic."""
from __future__ import annotations

import json
import os
import re
import time
from collections import OrderedDict
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import llm, sources
from .safety import RateLimiter, client_ip

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
TOPICS = json.loads((ROOT / "data" / "topics.json").read_text(encoding="utf-8"))
GRADES = list(TOPICS.keys())
SERP_MONTHLY_CAP = int(os.environ.get("SERP_MONTHLY_CAP", "90"))
DAILY_LLM_CAP = int(os.environ.get("LLM_DAILY_CAP", "2000"))
DAILY_IMAGE_CAP = int(os.environ.get("IMAGE_DAILY_CAP", "60"))

app = FastAPI(title="Lumen", docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory=STATIC), name="static")

img_limit = RateLimiter(int(os.environ.get("IMAGES_PER_HOUR", "40")), 3600)
ai_limit = RateLimiter(int(os.environ.get("AI_PER_HOUR", "60")), 3600)
draw_limit = RateLimiter(int(os.environ.get("DRAW_PER_HOUR", "6")), 3600)
budget = {"day": "", "llm": 0, "img": 0, "month": "", "serp": 0}


class LRU(OrderedDict):
    def __init__(self, cap: int, ttl: int):
        super().__init__()
        self.cap, self.ttl = cap, ttl

    def get_fresh(self, k):
        v = self.get(k)
        if not v or time.time() - v[0] > self.ttl:
            return None
        self.move_to_end(k)
        return v[1]

    def put(self, k, v):
        self[k] = (time.time(), v)
        self.move_to_end(k)
        while len(self) > self.cap:
            self.popitem(last=False)


image_cache = LRU(800, 7 * 86400)
draw_cache = LRU(40, 7 * 86400)  # generated pictures are ~0.3-1 MB each, so keep few
text_cache = LRU(800, 7 * 86400)


def spend(kind: str) -> bool:
    day, month = time.strftime("%Y-%m-%d"), time.strftime("%Y-%m")
    if budget["day"] != day:
        budget.update(day=day, llm=0, img=0)
    if budget["month"] != month:
        budget.update(month=month, serp=0)
    cap = {"llm": DAILY_LLM_CAP, "img": DAILY_IMAGE_CAP, "serp": SERP_MONTHLY_CAP}[kind]
    if budget[kind] >= cap:
        return False
    budget[kind] += 1
    return True


@app.middleware("http")
async def headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; "
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
    )
    return resp


@app.get("/")
async def index():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})


@app.get("/api/health")
async def health():
    return {"ok": True, "llm": llm.available(), "model": llm.MODEL.split("/")[-1] if llm.available() else None,
            "web_images": bool(sources.SERP_API_KEY), "draw": llm.available() and DAILY_IMAGE_CAP > 0}


@app.get("/api/topics")
async def topics():
    return JSONResponse(TOPICS, headers={"Cache-Control": "public, max-age=3600"})


def clean_topic(t: str) -> str:
    t = re.sub(r"^teacher approved\s*-\s*", "", (t or "").strip(), flags=re.I)
    t = re.sub(r"[\x00-\x1f<>{}\\]", "", t)
    if not 2 <= len(t) <= 80:
        raise HTTPException(400, "Topics should be between 2 and 80 characters.")
    return t


def clean_grade(g: str) -> str:
    return g if g in GRADES else "Grade 8"


def in_syllabus(topic: str, grade: str, subject: str) -> bool:
    return topic.lower() in (x.lower() for x in TOPICS.get(grade, {}).get(subject, []))


@app.get("/api/images")
async def images(request: Request, topic: str, grade: str = "Grade 8", subject: str = "", source: str = "web"):
    topic, grade = clean_topic(topic), clean_grade(grade)
    key = f"{source}|{grade}|{subject}|{topic}".lower()
    hit = image_cache.get_fresh(key)
    if hit is not None:
        return {"items": hit, "cached": True}
    if img_limit.check(client_ip(request.headers, request.client.host if request.client else "?")):
        raise HTTPException(429, "Too many searches this hour. Try again a little later.")
    items, note = [], None
    if source == "web":
        if sources.SERP_API_KEY and spend("serp"):
            q = f"{topic} labelled diagram {subject} {grade.lower()}".strip()
            try:
                items = await sources.google_images(q)
            except httpx.HTTPError:
                items = []
            if not items:
                note = "Web image search isn't available right now, so these are openly licensed diagrams instead."
        else:
            note = "Web image search is resting for this month, so these are openly licensed diagrams instead."
    if not items:
        try:
            items = await sources.commons(topic)
        except httpx.HTTPError:
            raise HTTPException(502, "The image service didn't answer. Please try again.")
    image_cache.put(key, items)
    return {"items": items, "cached": False, "note": note}


class TopicIn(BaseModel):
    topic: str = Field(max_length=120)
    grade: str = Field(default="Grade 8", max_length=20)
    subject: str = Field(default="", max_length=40)


GUARD = ("If the topic is not something a school student could reasonably study (for example it is violent, sexual, hateful, "
         "a person's private life, or nonsense), reply with exactly NOT_A_TOPIC and nothing else.")


def level(grade: str) -> str:
    n = int(re.sub(r"\D", "", grade) or 8)
    return f"a Grade {n} student (about {n + 5} years old)"


@app.post("/api/explain")
async def explain(body: TopicIn, request: Request):
    topic, grade = clean_topic(body.topic), clean_grade(body.grade)
    key = f"explain|{grade}|{body.subject}|{topic}".lower()

    async def run():
        cached = text_cache.get_fresh(key)
        if cached:
            yield f"event: delta\ndata: {json.dumps({'text': cached})}\n\n"
            yield "event: done\ndata: {}\n\n"
            return
        if not llm.available():
            yield f"event: error\ndata: {json.dumps({'msg': 'Explanations need an API key, which this server does not have.'})}\n\n"
            return
        if ai_limit.check(client_ip(request.headers, request.client.host if request.client else "?")) or not spend("llm"):
            yield f"event: error\ndata: {json.dumps({'msg': 'Lots of studying happening right now! Try again in a few minutes.'})}\n\n"
            return
        prompt = (
            f"Explain the topic \"{topic}\"{f' ({body.subject})' if body.subject else ''} to {level(grade)} who is looking at a "
            "labelled diagram of it. Write in second person (\"you\"), never first person. Use Markdown with exactly these sections:\n"
            "## In one line\n(one sentence)\n## The big idea\n(two short paragraphs)\n## Reading the diagram\n"
            "(4-6 bullets: a **part or label** - what it shows)\n## In real life\n(one example from everyday life)\n"
            "## Watch out\n(one common mistake students make)\n"
            "Keep it under 260 words, accurate, and friendly. " + GUARD
        )
        acc = ""
        try:
            async for d in llm.stream([{"role": "user", "content": prompt}], max_tokens=1500, temperature=0.4):
                acc += d
                if acc.strip().startswith("NOT_A_TOPIC"):
                    continue
                yield f"event: delta\ndata: {json.dumps({'text': d})}\n\n"
        except httpx.HTTPError:
            yield f"event: error\ndata: {json.dumps({'msg': 'The explanation service did not respond. Try again.'})}\n\n"
            return
        if not acc.strip():
            yield f"event: error\ndata: {json.dumps({'msg': 'The explanation came back empty. Please try again.'})}\n\n"
            return
        if acc.strip().startswith("NOT_A_TOPIC"):
            yield f"event: error\ndata: {json.dumps({'msg': 'That does not look like a school topic. Try something like “Water cycle” or “Mughal Empire”.'})}\n\n"
            return
        text_cache.put(key, acc)
        yield "event: done\ndata: {}\n\n"

    return StreamingResponse(run(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def valid_study(d: dict) -> dict:
    terms = [t for t in d.get("terms", []) if isinstance(t, dict) and t.get("term") and t.get("meaning")][:8]
    quiz = []
    for q in d.get("quiz", []):
        opts = q.get("options") if isinstance(q, dict) else None
        if isinstance(opts, list) and len(opts) == 4 and isinstance(q.get("answer"), int) and 0 <= q["answer"] < 4 and q.get("q"):
            quiz.append({"q": str(q["q"]), "options": [str(o) for o in opts], "answer": q["answer"], "why": str(q.get("why", ""))})
    m = d.get("map", {}) if isinstance(d.get("map"), dict) else {}
    nodes = [{"id": str(n["id"]), "label": str(n["label"])[:40]} for n in m.get("nodes", []) if isinstance(n, dict) and n.get("id") and n.get("label")][:12]
    ids = {n["id"] for n in nodes}
    edges = [{"from": str(e["from"]), "to": str(e["to"]), "label": str(e.get("label", ""))[:28]}
             for e in m.get("edges", []) if isinstance(e, dict) and str(e.get("from")) in ids and str(e.get("to")) in ids][:18]
    return {"terms": terms, "quiz": quiz[:5], "map": {"nodes": nodes, "edges": edges}, "fact": str(d.get("fact", ""))[:300]}


@app.post("/api/study")
async def study(body: TopicIn, request: Request):
    topic, grade = clean_topic(body.topic), clean_grade(body.grade)
    key = f"study|{grade}|{body.subject}|{topic}".lower()
    hit = text_cache.get_fresh(key)
    if hit:
        return hit
    if not llm.available():
        raise HTTPException(503, "Study tools need an API key, which this server does not have.")
    if ai_limit.check(client_ip(request.headers, request.client.host if request.client else "?")) or not spend("llm"):
        raise HTTPException(429, "Lots of studying happening right now! Try again in a few minutes.")
    prompt = (
        f"Create study material on \"{topic}\"{f' ({body.subject})' if body.subject else ''} for {level(grade)}. Reply with JSON only:\n"
        '{"terms": [6 objects {"term": "...", "meaning": "one short sentence"}],\n'
        ' "quiz": [5 objects {"q": "question", "options": ["a","b","c","d"], "answer": index 0-3 of the correct option, "why": "one-sentence explanation"}],\n'
        ' "map": {"nodes": [6-10 objects {"id": "n1", "label": "1-4 words"}], "edges": [objects {"from": "n1", "to": "n2", "label": "1-3 word relation"}]},\n'
        ' "fact": "one surprising, true fact"}\n'
        "The map is a concept map: the topic is node n1 and the other nodes are its key parts, stages or causes. "
        "Vary which option is correct. Everything must be accurate for the grade. "
        'If the topic is not something a school student could reasonably study, reply {"refuse": true}.'
    )
    try:
        raw = await llm.complete([{"role": "user", "content": prompt}], max_tokens=3000, temperature=0.4, json_mode=True)
    except httpx.HTTPError:
        raise HTTPException(502, "The study service did not respond. Try again.")
    d = llm.parse_json(raw)
    if d.get("refuse"):
        raise HTTPException(400, "That does not look like a school topic.")
    out = valid_study(d)
    if not (out["terms"] or out["quiz"]):
        raise HTTPException(502, "Couldn't build study material for that topic. Try rephrasing it.")
    text_cache.put(key, out)
    return out


@app.post("/api/illustrate")
async def illustrate(body: TopicIn, request: Request):
    topic, grade = clean_topic(body.topic), clean_grade(body.grade)
    key = f"draw|{topic}".lower()
    hit = draw_cache.get_fresh(key)
    if hit:
        return hit
    if not llm.available():
        raise HTTPException(503, "Illustrations need an API key, which this server does not have.")
    if draw_limit.check(client_ip(request.headers, request.client.host if request.client else "?")) or not spend("img"):
        raise HTTPException(429, "The illustrator needs a break. Try again later.")
    prompt = (f"A clean, friendly educational illustration of {topic}{f' ({body.subject})' if body.subject else ''} for a school textbook. "
              "Flat vector style, soft colours, white background, clear shapes, no text, no letters, no labels, no watermark.")
    try:
        out = await llm.image(prompt)
    except httpx.HTTPError:
        raise HTTPException(502, "The illustrator did not respond. Try again.")
    draw_cache.put(key, out)
    return out


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)
