# backend/main.py
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import pypdf
import google.generativeai as genai 
import io

import os
from dotenv import load_dotenv

load_dotenv() # Load environment variables from .env file


GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure API Key
try:
    genai.configure(api_key=GOOGLE_API_KEY)
except Exception as e:
    print(f"Error configuring Google AI: {e}")

# Store interview context
INTERVIEW_STATE = {
    "context_text": "",
    "job_role": "",
    "difficulty": "",
    "history": [] 
}

class ChatRequest(BaseModel):
    user_message: str

@app.post("/upload-context")
async def upload_context(
    file: UploadFile = File(...), 
    role: str = Form(...), 
    difficulty: str = Form(...)
):
    try:
        # 1. Read PDF
        content = await file.read()
        
        # Check if empty
        if len(content) == 0:
            raise HTTPException(status_code=400, detail="File is empty")

        # Parse with pypdf
        pdf_reader = pypdf.PdfReader(io.BytesIO(content))
        text = ""
        for page in pdf_reader.pages:
            text += page.extract_text() or ""
        
        # 2. Update State
        INTERVIEW_STATE["context_text"] = text[:30000]
        INTERVIEW_STATE["job_role"] = role
        INTERVIEW_STATE["difficulty"] = difficulty
        INTERVIEW_STATE["history"] = []
        
        # 3. Generate First Question (Gemini 2.5 Flash)
        model = genai.GenerativeModel(
            "models/gemini-2.5-flash", 
            system_instruction=f"You are a strict interviewer for the role of {role}."
        )
        
        prompt = f"The candidate has provided this reference material: {INTERVIEW_STATE['context_text'][:2000]}... Start by asking a relevant question based on this."

        response = model.generate_content(prompt)
        first_question = response.text
        
        # Save to history
        INTERVIEW_STATE["history"].append({"role": "model", "parts": [first_question]})
        
        return {"message": "Context loaded", "first_question": first_question}
    
    except Exception as e:
        print(f"Server Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/chat")
async def chat(request: ChatRequest):
    # 1. Add user answer to history
    INTERVIEW_STATE["history"].append({"role": "user", "parts": [request.user_message]})
    
    # 2. Prepare System Prompt
    system_instruction = f"""
    You are an interviewer for a {INTERVIEW_STATE['job_role']} position. Difficulty: {INTERVIEW_STATE['difficulty']}.
    Context from textbooks: {INTERVIEW_STATE['context_text'][:5000]}
    
    Task:
    1. Briefly validate or correct the user's last answer.
    2. Ask the next relevant question.
    Keep responses conversational and under 3 sentences.
    """
    
    try:
        model = genai.GenerativeModel("models/gemini-2.5-flash", system_instruction=system_instruction)
        
        # Pass history (excluding the current prompt which send_message handles)
        chat = model.start_chat(history=INTERVIEW_STATE["history"][:-1])
        response = chat.send_message(request.user_message)
        
        ai_response = response.text
        INTERVIEW_STATE["history"].append({"role": "model", "parts": [ai_response]})
        
        return {"response": ai_response}
    except Exception as e:
        print(f"Gemini Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/generate-feedback")
async def get_feedback():
    prompt = f"""
    Analyze this interview history and provide a JSON feedback report with:
    1. Score (0-10)
    2. Strengths
    3. Weaknesses
    4. Suggested Study Topics
    
    History: {str(INTERVIEW_STATE['history'])}
    """
    
    model = genai.GenerativeModel("models/gemini-2.5-flash")
    response = model.generate_content(prompt)
    
    return {"feedback": response.text}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)