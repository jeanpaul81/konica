
import { GoogleGenAI, Type } from "@google/genai";

/**
 * Analiza una imagen usando Gemini AI con lógica de reintentos para manejar errores temporales de red o servidor.
 */
export const analyzeImageForData = async (base64Image: string, prompt: string, maxRetries = 3) => {
  // Inicialización dinámica para asegurar el uso de la API KEY inyectada
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const response = await ai.models.generateContent({
        // Usamos gemini-3-flash-preview para tareas de visión y OCR de alta velocidad
        model: 'gemini-3-flash-preview',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: base64Image.split(',')[1],
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              extractedText: {
                type: Type.STRING,
                description: "The serial number or counter value found in the image",
              },
              confidence: {
                type: Type.NUMBER,
                description: "Confidence score from 0 to 1",
              }
            },
            required: ["extractedText"]
          }
        }
      });

      const textOutput = response.text;
      if (!textOutput) throw new Error("Respuesta vacía de la IA");
      
      const result = JSON.parse(textOutput);
      return result.extractedText || '';
      
    } catch (error: any) {
      console.error(`Gemini Intento ${attempt + 1} Fallido:`, error);
      
      // Si es el último intento, retornamos null para que el usuario ingrese el dato manualmente
      if (attempt === maxRetries - 1) return null;
      
      // Retroceso exponencial: espera 1.5s, 3s antes de reintentar
      const delay = Math.pow(2, attempt) * 1500;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return null;
};
