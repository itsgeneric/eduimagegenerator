# Educational Diagram Finder

A Flask web app that helps school students find a clear diagram and a short explanation for any topic in their syllabus.

## Features

- **Syllabus browser:** pick a grade, a subject and a topic from `topics.json` (for example, Grade 5 → Science → Photosynthesis).
- **Diagram search:** finds a diagram for `"<grade> <subject> <topic> diagram"` through an image-search API.
- **Explanation:** generates a short, student-facing explanation of the topic with Llama 3.3 70B through the Together AI API.
- **Accounts and roles:** student and teacher accounts with hashed passwords (SQLite) and 30-minute sessions.
- **Teacher approval:** teachers can approve a custom prompt, which then becomes a topic available to students.

## Stack

Python · Flask · SQLite · Together AI (Llama 3.3 70B) · Jinja2 templates · Gunicorn (Procfile for Heroku-style deployment)

## Running it

```bash
pip install -r requirements.txt
export TOGETHER_API_KEY=...        # plus the key for the image-search API used in app.py
python app.py
```
