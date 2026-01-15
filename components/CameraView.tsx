
import React, { useRef, useState, useEffect } from 'react';

interface CameraViewProps {
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
  title: string;
}

const CameraView: React.FC<CameraViewProps> = ({ onCapture, onClose, title }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isFlashOn, setIsFlashOn] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const startCamera = async () => {
    try {
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        }
      };
      const newStream = await navigator.mediaDevices.getUserMedia(constraints);
      setStream(newStream);
      if (videoRef.current) {
        videoRef.current.srcObject = newStream;
      }
    } catch (err) {
      alert("Error al acceder a la cámara: " + err);
    }
  };

  useEffect(() => {
    startCamera();
    return () => {
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);

  const handleCapture = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        onCapture(dataUrl);
      }
    }
  };

  const toggleFlash = async () => {
    const track = stream?.getVideoTracks()[0];
    if (track && 'applyConstraints' in track) {
      try {
        const capabilities = (track as any).getCapabilities?.() || {};
        if (capabilities.torch) {
          await track.applyConstraints({
            advanced: [{ torch: !isFlashOn } as any]
          });
          setIsFlashOn(!isFlashOn);
        } else {
          alert("Flash no soportado en este dispositivo");
        }
      } catch (e) {
        console.error(e);
      }
    }
  };

  const handleZoomChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setZoom(val);
    const track = stream?.getVideoTracks()[0];
    if (track && 'applyConstraints' in track) {
      try {
        await track.applyConstraints({
          advanced: [{ zoom: val } as any]
        });
      } catch (e) {
        // Zoom might not be supported in some browsers/devices via this API
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col">
      <div className="p-4 flex justify-between items-center text-white bg-black/50 backdrop-blur-md">
        <button onClick={onClose} className="p-2">
          <i className="fas fa-arrow-left text-xl"></i>
        </button>
        <h2 className="font-bold">{title}</h2>
        <button onClick={toggleFlash} className={`p-2 ${isFlashOn ? 'text-yellow-400' : 'text-white'}`}>
          <i className={`fas ${isFlashOn ? 'fa-bolt' : 'fa-bolt-slash'} text-xl`}></i>
        </button>
      </div>

      <div className="flex-1 relative overflow-hidden flex items-center justify-center">
        <video 
          ref={videoRef} 
          autoPlay 
          playsInline 
          className="w-full h-full object-cover"
        />
        <canvas ref={canvasRef} className="hidden" />
      </div>

      <div className="p-6 bg-black/80 flex flex-col gap-6 items-center">
        <div className="w-full max-w-xs flex items-center gap-4 text-white">
          <i className="fas fa-search-minus"></i>
          <input 
            type="range" 
            min="1" 
            max="5" 
            step="0.1" 
            value={zoom} 
            onChange={handleZoomChange}
            className="flex-1 accent-blue-500"
          />
          <i className="fas fa-search-plus"></i>
        </div>

        <button 
          onClick={handleCapture}
          className="w-20 h-20 bg-white rounded-full border-8 border-gray-400 active:scale-95 transition-transform"
        />
      </div>
    </div>
  );
};

export default CameraView;
