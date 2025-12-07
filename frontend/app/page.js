"use client";
import { useState, useEffect, useRef } from "react";
import { SimliClient } from "simli-client";
import axios from "axios";
import { Mic, Square, Upload } from "lucide-react";

const SIMLI_API_KEY = process.env.NEXT_PUBLIC_SIMLI_API_KEY;
const SIMLI_FACE_ID = process.env.NEXT_PUBLIC_SIMLI_FACE_ID;
const ELEVENLABS_API_KEY = process.env.NEXT_PUBLIC_ELEVENLABS_KEY;
const ELEVENLABS_VOICE_ID = process.env.NEXT_PUBLIC_ELEVENLABS_VOICE_ID;

const simliClient = new SimliClient();

export default function Interviewer() {
  const [setupDone, setSetupDone] = useState(false);
  const [role, setRole] = useState("Software Engineer");
  const [difficulty, setDifficulty] = useState("Medium");
  const [file, setFile] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [conversation, setConversation] = useState([]);
  const [feedback, setFeedback] = useState(null);
  
  const videoRef = useRef(null);
  const audioRef = useRef(null);

  // 1. Initialize Simli (Fixed with Delay)
  useEffect(() => {
    if (setupDone) {
      // We wrap this in a timeout to ensure the <video> tag is fully rendered by the browser
      const timer = setTimeout(async () => {
        if (videoRef.current && audioRef.current) {
            console.log("Initializing Simli...");
            
            simliClient.Initialize({ apiKey: SIMLI_API_KEY });

            try {
                await simliClient.start({
                    videoRef: videoRef.current, 
                    audioRef: audioRef.current,
                    faceId: SIMLI_FACE_ID,
                    handleSilence: true
                });
                console.log("Simli Started Successfully");
            } catch (error) {
                console.error("Simli Start Error:", error);
            }
        }
      }, 500); // 500ms delay to allow DOM painting

      return () => {
          clearTimeout(timer);
          simliClient.close();
      };
    }
  }, [setupDone]); 

  // 2. Handle File Upload & Start
  const startInterview = async () => {
    if (!file) return alert("Please upload a textbook PDF");
    
    const formData = new FormData();
    formData.append("file", file);
    formData.append("role", role);
    formData.append("difficulty", difficulty);

    try {
      const res = await axios.post("http://localhost:8000/upload-context", formData);
      setSetupDone(true);
      
      const firstQ = res.data.first_question;
      setConversation(prev => [...prev, { sender: "AI", text: firstQ }]);
      
      // Wait for avatar to load, then speak
      setTimeout(() => speakResponse(firstQ), 3000);
      
    } catch (e) {
      console.error(e);
      alert("Backend error. Is your Python server running?");
    }
  };

  // 3. Text-to-Speech (ElevenLabs) -> Simli
  const speakResponse = async (text) => {
    if (!text) return;
    try {
      console.log("Generating Audio with Key:", ELEVENLABS_API_KEY.slice(0, 5) + "..."); // Debug log
      
      const ttsRes = await axios.post(
        `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}?output_format=pcm_16000`,
        { 
            text: text, 
            model_id: "eleven_monolingual_v1"
        },
        { 
          headers: { 
              "xi-api-key": ELEVENLABS_API_KEY,
              "Content-Type": "application/json"
          },
          responseType: "arraybuffer"
        }
      );

      // Send to Simli
      const audioData = new Uint8Array(ttsRes.data);
      console.log("Audio generated, sending to Simli...");
      await simliClient.sendAudio(audioData); 

    } catch (e) {
      console.error("TTS Error:", e);
      if (e.response && e.response.status === 401) {
          alert("ElevenLabs API Key is Invalid! Check your code.");
      }
    }
  };

  // 4. Microphone Logic
  const toggleMic = () => {
    if (isRecording) {
      setIsRecording(false);
    } else {
      setIsRecording(true);
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognition) return alert("Use Chrome for Speech Recognition");

      const recognition = new SpeechRecognition();
      recognition.lang = 'en-US';
      
      recognition.onresult = async (event) => {
        const userText = event.results[0][0].transcript;
        setConversation(prev => [...prev, { sender: "You", text: userText }]);
        
        try {
            const aiRes = await axios.post("http://localhost:8000/chat", { user_message: userText });
            const aiReply = aiRes.data.response;
            setConversation(prev => [...prev, { sender: "AI", text: aiReply }]);
            speakResponse(aiReply);
        } catch(e) { console.error(e); }
        setIsRecording(false);
      };
      recognition.start();
    }
  };

  const endInterview = async () => {
    try {
        const res = await axios.get("http://localhost:8000/generate-feedback");
        setFeedback(res.data.feedback);
        setSetupDone(false); 
    } catch(e) { console.error(e); }
  };

  return (
    <div className="min-h-screen bg-neutral-900 text-white p-8 font-sans">
      <header className="mb-8 flex justify-between items-center">
        <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-purple-500 bg-clip-text text-transparent">VIVA.ai</h1>
        {setupDone && <button onClick={endInterview} className="bg-red-500 hover:bg-red-600 px-4 py-2 rounded font-bold">End Interview</button>}
      </header>

      {!setupDone ? (
        <div className="max-w-md mx-auto bg-neutral-800 p-8 rounded-xl border border-neutral-700 shadow-2xl">
          <h2 className="text-xl mb-4 font-semibold">Interview Setup</h2>
          
          <label className="block mb-2 text-neutral-400">Target Role</label>
          <input className="w-full bg-neutral-900 border border-neutral-700 p-2 rounded mb-4" value={role} onChange={e => setRole(e.target.value)} />
          
          <label className="block mb-2 text-neutral-400">Difficulty</label>
          <select className="w-full bg-neutral-900 border border-neutral-700 p-2 rounded mb-4" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
            <option>Junior</option><option>Mid-Level</option><option>Senior</option>
          </select>
          
          <label className="block mb-2 text-neutral-400">Upload Textbook (PDF)</label>
          <div className="border-2 border-dashed border-neutral-600 rounded-lg p-8 text-center mb-6 cursor-pointer hover:border-blue-500 transition relative">
             <input type="file" accept="application/pdf" onChange={e => setFile(e.target.files[0])} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
             <div className="flex flex-col items-center"><Upload className="mb-2 text-neutral-500"/><span className="text-sm text-neutral-400">{file ? file.name : "Click to upload context"}</span></div>
          </div>
          
          <button onClick={startInterview} className="w-full bg-blue-600 hover:bg-blue-500 py-3 rounded-lg font-bold transition">Start Session</button>
        </div>
      ) : !feedback ? (
        <div className="flex flex-col md:flex-row gap-8 h-[70vh]">
            <div className="w-full md:w-1/2 bg-black rounded-2xl overflow-hidden relative border border-neutral-700 shadow-[0_0_50px_rgba(0,0,0,0.5)]">
                {/* VIDEO & AUDIO ELEMENTS FOR SIMLI */}
                <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover"></video>
                <audio ref={audioRef} autoPlay></audio>
                
                <div className="absolute bottom-6 left-1/2 -translate-x-1/2">
                    <button onClick={toggleMic} className={`p-5 rounded-full transition-all duration-300 ${isRecording ? 'bg-red-500 scale-110 shadow-lg shadow-red-500/50' : 'bg-white text-black hover:bg-gray-200'}`}>
                        {isRecording ? <Square fill="currentColor" size={24} /> : <Mic size={24} />}
                    </button>
                </div>
            </div>
            <div className="w-full md:w-1/2 bg-neutral-800 rounded-2xl p-6 overflow-y-auto border border-neutral-700">
                <div className="space-y-4">
                    {conversation.map((msg, i) => (
                        <div key={i} className={`flex ${msg.sender === "You" ? "justify-end" : "justify-start"}`}>
                            <div className={`max-w-[80%] p-3 rounded-lg text-sm ${msg.sender === "You" ? "bg-blue-600/20 text-blue-200" : "bg-neutral-700 text-neutral-200"}`}><strong>{msg.sender}:</strong> {msg.text}</div>
                        </div>
                    ))}
                    <div className="h-4"></div> 
                </div>
            </div>
        </div>
      ) : (
        <div className="max-w-2xl mx-auto bg-neutral-800 p-8 rounded-xl border border-neutral-700">
            <h2 className="text-2xl font-bold mb-4 text-green-400">Interview Analysis</h2>
            <div className="whitespace-pre-wrap text-neutral-300 leading-relaxed font-mono text-sm">{feedback}</div>
            <button onClick={() => window.location.reload()} className="mt-8 text-neutral-500 underline hover:text-white">Start New Session</button>
        </div>
      )}
    </div>
  );
}