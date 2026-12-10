"""Fake OpenAI-compatible API for developing the UI without a key.

    uvicorn tests.mock_llm:app --port 8775
    LLM_BASE_URL=http://127.0.0.1:8775/v1 LLM_API_KEY=test uvicorn app.main:app
"""
import asyncio
import json

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse

app = FastAPI()

TEXT = """## In one line
The water cycle is the journey water takes as it moves between the oceans, the air and the land.
## The big idea
The Sun heats water in seas, lakes and rivers, and some of it turns into invisible water vapour that rises into the air.

High up, the air is cooler, so the vapour cools and condenses into tiny droplets that form clouds. When the droplets join and grow heavy, they fall as rain, snow or hail.
## Reading the diagram
- **Evaporation**: arrows rising from the sea show water turning into vapour.
- **Condensation**: the clouds show vapour cooling into droplets.
- **Precipitation**: rain or snow falling from the clouds.
- **Collection**: rivers and groundwater carrying water back to the sea.
## In real life
The fog on a cold bathroom mirror after a hot shower is condensation happening right in front of you.
## Watch out
Clouds are not water vapour. They are tiny drops of liquid water, which is why you can see them."""

STUDY = {
    "terms": [{"term": "Evaporation", "meaning": "Liquid water turning into water vapour when heated."},
              {"term": "Condensation", "meaning": "Water vapour cooling and turning back into liquid droplets."},
              {"term": "Precipitation", "meaning": "Water falling from clouds as rain, snow, sleet or hail."},
              {"term": "Collection", "meaning": "Water gathering in oceans, lakes, rivers and underground."},
              {"term": "Transpiration", "meaning": "Plants releasing water vapour through their leaves."},
              {"term": "Groundwater", "meaning": "Water stored in soil and rocks below the surface."}],
    "quiz": [{"q": "What powers the water cycle?", "options": ["The Moon", "The Sun", "Wind", "Earth's core"], "answer": 1, "why": "The Sun's heat makes water evaporate."},
             {"q": "Clouds are made of…", "options": ["Water vapour", "Smoke", "Tiny liquid droplets or ice", "Dust only"], "answer": 2, "why": "Vapour is invisible; clouds are droplets."},
             {"q": "Which step returns water to the ground?", "options": ["Precipitation", "Evaporation", "Condensation", "Transpiration"], "answer": 0, "why": "Rain and snow are precipitation."},
             {"q": "Plants add water vapour to the air by…", "options": ["Photosynthesis", "Respiration", "Germination", "Transpiration"], "answer": 3, "why": "Leaves release vapour through stomata."},
             {"q": "Fog on a cold mirror is an example of…", "options": ["Melting", "Condensation", "Evaporation", "Freezing"], "answer": 1, "why": "Warm vapour cools on the mirror into droplets."}],
    "map": {"nodes": [{"id": "n1", "label": "Water cycle"}, {"id": "n2", "label": "Sun"}, {"id": "n3", "label": "Evaporation"}, {"id": "n4", "label": "Condensation"},
                      {"id": "n5", "label": "Clouds"}, {"id": "n6", "label": "Precipitation"}, {"id": "n7", "label": "Collection"}, {"id": "n8", "label": "Transpiration"}],
            "edges": [{"from": "n2", "to": "n3", "label": "heats water"}, {"from": "n3", "to": "n4", "label": "vapour cools"}, {"from": "n4", "to": "n5", "label": "forms"},
                      {"from": "n5", "to": "n6", "label": "releases"}, {"from": "n6", "to": "n7", "label": "gathers in"}, {"from": "n7", "to": "n3", "label": "repeats"},
                      {"from": "n8", "to": "n4", "label": "adds vapour"}, {"from": "n1", "to": "n2", "label": "driven by"}]},
    "fact": "A single water molecule can spend over 3,000 years in the ocean before it evaporates.",
}


@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    if not body.get("stream"):
        return JSONResponse({"choices": [{"message": {"content": json.dumps(STUDY)}}]})

    async def gen():
        for i in range(0, len(TEXT), 8):
            yield "data: " + json.dumps({"choices": [{"delta": {"content": TEXT[i:i + 8]}}]}) + "\n\n"
            await asyncio.sleep(0.01)
        yield "data: [DONE]\n\n"
    return StreamingResponse(gen(), media_type="text/event-stream")


@app.post("/v1/images/generations")
async def images():
    return {"data": [{"url": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/94/Water_cycle.png/640px-Water_cycle.png"}]}
