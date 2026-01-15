
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { InventoryItem, AppTab, PhotoRecord, PhotoType } from './types';
import CameraView from './components/CameraView';
import { analyzeImageForData } from './services/geminiService';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AppTab>(AppTab.NEW_RECORD);
  const [records, setRecords] = useState<InventoryItem[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<InventoryItem | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraPurpose, setCameraPurpose] = useState<PhotoType | null>(null);
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('Auditoría Completada');
  const [showSyncInfo, setShowSyncInfo] = useState(false);
  
  const reportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialFormState: Partial<InventoryItem> = {
    marca: 'Konica Minolta',
    modelo: 'bizhub 651i',
    serieCaja: '',
    serieEquipo: '',
    contadorInicial: 0,
    estadoFisico: 'OK',
    accesoriosCompletos: true,
    pruebaFuncional: true,
    tonerInstalado: true,
    cablePoderOriginal: true,
    bandejasCompletas: true,
    sinDanos: true,
    copiaPrueba: true,
    areaDestino: '',
    observaciones: '',
    fotos: []
  };

  const [formData, setFormData] = useState<Partial<InventoryItem>>(initialFormState);

  useEffect(() => {
    const saved = localStorage.getItem('km_inventory_records');
    if (saved) {
      try {
        setRecords(JSON.parse(saved));
      } catch (e) {
        console.error("Error cargando DB local", e);
      }
    }
  }, []);

  const saveToStorage = (updatedRecords: InventoryItem[]) => {
    localStorage.setItem('km_inventory_records', JSON.stringify(updatedRecords));
    setRecords(updatedRecords);
  };

  const generateUUID = () => {
    return 'km-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  };

  const handleCapture = async (dataUrl: string) => {
    if (!cameraPurpose) return;
    
    const newPhoto: PhotoRecord = {
      id: Date.now().toString(),
      type: cameraPurpose,
      dataUrl,
      timestamp: Date.now()
    };

    setFormData(prev => ({
      ...prev,
      fotos: [...(prev.fotos || []).filter(p => p.type !== cameraPurpose), newPhoto]
    }));
    
    setIsCameraOpen(false);
    setIsProcessingAI(true);

    let prompt = "";
    if (cameraPurpose === 'caja') prompt = "Extrae el número de serie de esta etiqueta de embalaje de Konica Minolta. Responde solo con el texto del serial.";
    if (cameraPurpose === 'equipo') prompt = "Extrae el número de serie de esta placa metálica de equipo. Responde solo con el texto del serial.";
    if (cameraPurpose === 'contador') prompt = "Extrae el número total de copias (contador) del panel digital. Responde solo con el número.";

    const extracted = await analyzeImageForData(dataUrl, prompt);
    if (extracted) {
      if (cameraPurpose === 'caja') setFormData(prev => ({ ...prev, serieCaja: extracted.trim().toUpperCase() }));
      if (cameraPurpose === 'equipo') setFormData(prev => ({ ...prev, serieEquipo: extracted.trim().toUpperCase() }));
      if (cameraPurpose === 'contador') setFormData(prev => ({ ...prev, contadorInicial: parseInt(extracted.replace(/\D/g,'')) || 0 }));
    }
    
    setIsProcessingAI(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((formData.fotos?.length || 0) < 3) {
      alert("Atención: Es obligatorio capturar las 3 fotos de evidencia.");
      return;
    }

    setIsSaving(true);
    const match = formData.serieCaja === formData.serieEquipo && formData.serieCaja !== '';
    let obs = formData.observaciones || '';
    if (!match && formData.serieCaja && formData.serieEquipo && !obs.includes("DISCREPANCIA")) {
      obs = "⚠️ DISCREPANCIA DE SERIE DETECTADA. " + obs;
    }

    const newRecord: InventoryItem = {
      ...(formData as InventoryItem),
      id: records.length > 0 ? Math.max(...records.map(r => r.id)) + 1 : 1,
      uuid: generateUUID(),
      coincide: match,
      observaciones: obs,
      fechaRegistro: new Date().toISOString()
    };

    setTimeout(() => {
      const updated = [newRecord, ...records];
      saveToStorage(updated);
      setIsSaving(false);
      setToastMsg('Auditoría Archivada');
      setShowToast(true);
      setFormData(initialFormState);
      setTimeout(() => {
        setShowToast(false);
        setActiveTab(AppTab.HISTORY);
      }, 1500);
    }, 800);
  };

  const handleExportDB = () => {
    setIsExporting(true);
    const dataStr = JSON.stringify(records, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `KM_DB_FULL_SYNC_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setIsExporting(false);
  };

  const handleImportDB = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsExporting(true);
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData: InventoryItem[] = JSON.parse(event.target?.result as string);
        const currentUuids = new Set(records.map(r => r.uuid));
        const newItems = importedData.filter(item => item.uuid && !currentUuids.has(item.uuid));

        if (newItems.length === 0) {
          alert("Sincronización completa: Tu base de datos ya contiene estos registros.");
        } else {
          const mergedRecords = [...newItems, ...records];
          const indexedRecords = mergedRecords.map((r, i) => ({ ...r, id: mergedRecords.length - i }));
          saveToStorage(indexedRecords);
          setToastMsg(`Sincronizados ${newItems.length} registros nuevos`);
          setShowToast(true);
          setTimeout(() => setShowToast(false), 2000);
        }
      } catch (err) {
        alert("Archivo inválido o corrupto.");
      } finally {
        setIsExporting(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const exportToExcel = async () => {
    if (records.length === 0) return;
    setIsExporting(true);
    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Inventario Maestro KM');

      // Definición de columnas con todos los campos
      worksheet.columns = [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'UUID', key: 'uuid', width: 25 },
        { header: 'Fecha Registro', key: 'fecha', width: 22 },
        { header: 'Marca', key: 'marca', width: 15 },
        { header: 'Modelo', key: 'modelo', width: 15 },
        { header: 'Serie Caja', key: 'sn_caja', width: 20 },
        { header: 'Serie Equipo', key: 'sn_equipo', width: 20 },
        { header: 'Audit OK', key: 'audit', width: 10 },
        { header: 'Contador', key: 'contador', width: 12 },
        { header: 'Estado Físico', key: 'estado', width: 15 },
        { header: 'Área Destino', key: 'area', width: 20 },
        { header: 'Accesorios', key: 'acc', width: 12 },
        { header: 'Tóner', key: 'toner', width: 12 },
        { header: 'Cables', key: 'cables', width: 12 },
        { header: 'Bandejas', key: 'bandejas', width: 12 },
        { header: 'Sin Daños', key: 'sin_danos', width: 12 },
        { header: 'Observaciones', key: 'obs', width: 40 },
        { header: 'FOTO CAJA', key: 'img1', width: 30 },
        { header: 'FOTO EQUIPO', key: 'img2', width: 30 },
        { header: 'FOTO CONTADOR', key: 'img3', width: 30 }
      ];

      // Estilo de encabezado
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 30;

      // Inserción de datos y fotos
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        const rowIndex = i + 2;
        const row = worksheet.addRow({
          id: record.id,
          uuid: record.uuid,
          fecha: new Date(record.fechaRegistro).toLocaleString(),
          marca: record.marca,
          modelo: record.modelo,
          sn_caja: record.serieCaja,
          sn_equipo: record.serieEquipo,
          audit: record.coincide ? 'SÍ' : 'NO',
          contador: record.contadorInicial,
          estado: record.estadoFisico,
          area: record.areaDestino,
          acc: record.accesoriosCompletos ? 'OK' : 'FALTA',
          toner: record.tonerInstalado ? 'OK' : 'FALTA',
          cables: record.cablePoderOriginal ? 'OK' : 'NO ORIG',
          bandejas: record.bandejasCompletas ? 'OK' : 'FALTA',
          sin_danos: record.sinDanos ? 'SÍ' : 'DAÑADO',
          obs: record.observaciones
        });

        row.height = 100; // Espacio para las miniaturas
        row.alignment = { vertical: 'middle', horizontal: 'left' };

        // Procesar fotos para este registro
        for (const foto of record.fotos) {
          try {
            const imageId = workbook.addImage({
              base64: foto.dataUrl,
              extension: 'jpeg',
            });

            let colIndex = 17; // Default Col R
            if (foto.type === 'equipo') colIndex = 18; // Col S
            if (foto.type === 'contador') colIndex = 19; // Col T

            worksheet.addImage(imageId, {
              tl: { col: colIndex, row: rowIndex - 1 },
              ext: { width: 130, height: 130 },
              editAs: 'oneCell'
            });
          } catch (e) {
            console.error("Error insertando imagen en Excel:", e);
          }
        }
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `REPORTE_MAESTRO_KM_${new Date().toISOString().split('T')[0]}.xlsx`;
      anchor.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      alert("Error crítico al generar Excel.");
    } finally {
      setIsExporting(false);
    }
  };

  const exportToPDF = async () => {
    if (!selectedRecord || !reportRef.current) return;
    setIsExporting(true);
    try {
      const element = reportRef.current;
      const canvas = await html2canvas(element, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`CERTIFICADO_KM_${selectedRecord.serieEquipo || selectedRecord.uuid}.pdf`);
    } catch (error) {
      alert("Error al generar PDF.");
    } finally {
      setIsExporting(false);
    }
  };

  const renderPhotoSlot = (type: PhotoType, label: string) => {
    const photo = formData.fotos?.find(p => p.type === type);
    return (
      <div className="flex flex-col items-center flex-1">
        <div 
          onClick={() => { setCameraPurpose(type); setIsCameraOpen(true); }}
          className={`w-full aspect-square rounded-2xl border-2 border-dashed flex items-center justify-center cursor-pointer overflow-hidden relative transition-all ${photo ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
        >
          {photo ? (
            <img src={photo.dataUrl} className="w-full h-full object-cover" alt={label} />
          ) : (
            <div className="text-center p-1">
              <i className="fas fa-camera text-2xl text-slate-300 mb-1"></i>
              <p className="text-[10px] text-slate-400 font-black uppercase tracking-tighter">{label}</p>
            </div>
          )}
          {photo && <div className="absolute top-1 right-1 bg-green-500 text-white w-6 h-6 flex items-center justify-center rounded-full shadow-md border border-white"><i className="fas fa-check text-xs"></i></div>}
        </div>
      </div>
    );
  };

  const ChecklistItem = ({ label, field }: { label: string, field: keyof InventoryItem }) => (
    <div className="flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-200">
      <span className="text-xs font-black text-slate-600 uppercase tracking-tight">{label}</span>
      <button 
        type="button"
        onClick={() => setFormData(prev => ({...prev, [field]: !prev[field]}))}
        className={`w-12 h-7 rounded-full transition-all relative ${formData[field] ? 'bg-emerald-500' : 'bg-slate-200'}`}
      >
        <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-sm ${formData[field] ? 'left-6' : 'left-1'}`}></div>
      </button>
    </div>
  );

  return (
    <div className="min-h-screen pb-24 bg-slate-100 text-slate-900">
      {(isSaving || isExporting) && (
        <div className="fixed inset-0 z-[110] bg-blue-900/80 backdrop-blur-md flex items-center justify-center flex-col gap-4">
          <div className="w-16 h-16 border-4 border-white border-t-transparent rounded-full animate-spin"></div>
          <p className="text-white font-black uppercase tracking-widest text-sm">Generando Reportes Multimedia...</p>
        </div>
      )}

      {showToast && (
        <div className="fixed top-10 left-1/2 -translate-x-1/2 z-[100] bg-emerald-600 text-white px-8 py-5 rounded-2xl shadow-2xl flex items-center gap-4 animate-slideDown">
          <i className="fas fa-check-double text-2xl"></i>
          <span className="font-black uppercase text-sm tracking-widest">{toastMsg}</span>
        </div>
      )}

      <header className="bg-blue-900 text-white p-5 sticky top-0 z-40 shadow-2xl border-b-2 border-blue-950">
        <div className="flex items-center justify-between max-w-2xl mx-auto">
          <div className="flex items-center gap-4">
            <div className="bg-white p-2 rounded-2xl shadow-inner"><i className="fas fa-print text-blue-900 text-2xl"></i></div>
            <div>
              <h1 className="font-black text-lg uppercase tracking-tighter leading-none">KM AUDIT ELITE</h1>
              <p className="text-[10px] opacity-70 uppercase font-mono font-bold tracking-[0.2em] mt-1">Enterprise Asset Control</p>
            </div>
          </div>
        </div>
      </header>

      <main className="p-4 max-w-2xl mx-auto">
        {activeTab === AppTab.NEW_RECORD && (
          <form onSubmit={handleSubmit} className="space-y-6 animate-fadeIn">
            
            {/* 01. IDENTIFICACIÓN - INPUTS GRANDES */}
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-2 bg-blue-600 h-full"></div>
              <h3 className="text-blue-900 font-black text-xs mb-6 flex items-center gap-2 uppercase tracking-widest">
                <i className="fas fa-id-card"></i> 01. Información de Activo
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">Marca del Fabricante</label>
                  <input 
                    type="text" 
                    value={formData.marca} 
                    onChange={e => setFormData(prev => ({...prev, marca: e.target.value}))} 
                    className="w-full border-2 border-slate-200 p-5 rounded-2xl text-xl font-black bg-white focus:border-blue-500 outline-none transition-all shadow-sm" 
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">Modelo de Equipo</label>
                  <input 
                    type="text" 
                    value={formData.modelo} 
                    onChange={e => setFormData(prev => ({...prev, modelo: e.target.value}))} 
                    className="w-full border-2 border-slate-200 p-5 rounded-2xl text-xl font-black bg-white focus:border-blue-500 outline-none transition-all shadow-sm" 
                  />
                </div>
              </div>
            </section>

            {/* 02. VERIFICACIÓN DE SERIES */}
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-2 bg-orange-500 h-full"></div>
              <h3 className="text-blue-900 font-black text-xs mb-6 flex items-center gap-2 uppercase tracking-widest">
                <i className="fas fa-fingerprint"></i> 02. Identificadores de Serie (OCR)
              </h3>
              <div className="space-y-5">
                <div className="relative">
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">S/N Externo (Embalaje)</label>
                  <input 
                    type="text" 
                    value={formData.serieCaja} 
                    onChange={e => setFormData(prev => ({...prev, serieCaja: e.target.value.toUpperCase()}))} 
                    className="w-full border-2 border-slate-200 p-5 rounded-2xl text-2xl font-mono font-black bg-white focus:border-blue-500 outline-none shadow-sm" 
                    placeholder="S/N CAJA" 
                  />
                  <button type="button" onClick={() => { setCameraPurpose('caja'); setIsCameraOpen(true); }} className="absolute right-3 top-9 bg-blue-600 text-white w-12 h-12 rounded-2xl shadow-lg flex items-center justify-center active:scale-90"><i className="fas fa-expand-alt text-lg"></i></button>
                </div>
                <div className="relative">
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">S/N Interno (Chasis)</label>
                  <input 
                    type="text" 
                    value={formData.serieEquipo} 
                    onChange={e => setFormData(prev => ({...prev, serieEquipo: e.target.value.toUpperCase()}))} 
                    className="w-full border-2 border-slate-200 p-5 rounded-2xl text-2xl font-mono font-black bg-white focus:border-blue-500 outline-none shadow-sm" 
                    placeholder="S/N EQUIPO" 
                  />
                  <button type="button" onClick={() => { setCameraPurpose('equipo'); setIsCameraOpen(true); }} className="absolute right-3 top-9 bg-blue-600 text-white w-12 h-12 rounded-2xl shadow-lg flex items-center justify-center active:scale-90"><i className="fas fa-expand-alt text-lg"></i></button>
                </div>
              </div>
            </section>

            {/* 03. EVIDENCIA FOTOGRÁFICA */}
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 relative overflow-hidden">
               <div className="absolute top-0 left-0 w-2 bg-purple-600 h-full"></div>
               <h3 className="text-blue-900 font-black text-xs mb-6 flex items-center gap-2 uppercase tracking-widest">
                <i className="fas fa-images"></i> 03. Registro Visual Requerido
              </h3>
              <div className="flex gap-4">
                {renderPhotoSlot('caja', 'Foto Caja')}
                {renderPhotoSlot('equipo', 'Foto Placa')}
                {renderPhotoSlot('contador', 'Foto Panel')}
              </div>
              {isProcessingAI && (
                <div className="mt-4 p-4 bg-blue-50 rounded-2xl flex items-center justify-center gap-4 border border-blue-100 animate-pulse">
                  <div className="w-5 h-5 border-3 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                  <span className="text-xs text-blue-800 font-black uppercase tracking-widest">IA Analizando Caracteres...</span>
                </div>
              )}
            </section>

            {/* 04. INSPECCIÓN TÉCNICA */}
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 relative overflow-hidden">
               <div className="absolute top-0 left-0 w-2 bg-emerald-600 h-full"></div>
               <h3 className="text-blue-900 font-black text-xs mb-6 flex items-center gap-2 uppercase tracking-widest">
                <i className="fas fa-check-circle"></i> 04. Auditoría de Componentes
              </h3>
              
              <div className="mb-6">
                <label className="text-[10px] font-black text-slate-400 uppercase mb-3 block tracking-widest">Estado de integridad física</label>
                <div className="flex gap-3">
                  <button type="button" onClick={() => setFormData(prev => ({...prev, estadoFisico: 'OK'}))} className={`flex-1 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-all ${formData.estadoFisico === 'OK' ? 'bg-emerald-600 text-white shadow-xl' : 'bg-white border-2 border-slate-100 text-slate-400'}`}>Integridad OK</button>
                  <button type="button" onClick={() => setFormData(prev => ({...prev, estadoFisico: 'OBSERVADO'}))} className={`flex-1 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-all ${formData.estadoFisico === 'OBSERVADO' ? 'bg-rose-600 text-white shadow-xl' : 'bg-white border-2 border-slate-100 text-slate-400'}`}>Observado</button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ChecklistItem label="Accesorios en Caja" field="accesoriosCompletos" />
                <ChecklistItem label="Equipo Enciende" field="pruebaFuncional" />
                <ChecklistItem label="Consumibles OK" field="tonerInstalado" />
                <ChecklistItem label="Cableado Original" field="cablePoderOriginal" />
                <ChecklistItem label="Gavetas de Papel" field="bandejasCompletas" />
                <ChecklistItem label="Sin Abolladuras" field="sinDanos" />
                <ChecklistItem label="Copia de Test" field="copiaPrueba" />
                <ChecklistItem label="Software / FW" field="pruebaFuncional" />
              </div>
            </section>

            {/* 05. DATOS DE GESTIÓN */}
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 relative overflow-hidden">
               <div className="absolute top-0 left-0 w-2 bg-indigo-600 h-full"></div>
               <h3 className="text-blue-900 font-black text-xs mb-6 flex items-center gap-2 uppercase tracking-widest">
                <i className="fas fa-clipboard-list"></i> 05. Gestión y Localización
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">Contador Total de Vida</label>
                  <input 
                    type="number" 
                    value={formData.contadorInicial} 
                    onChange={e => setFormData(prev => ({...prev, contadorInicial: parseInt(e.target.value)}))} 
                    className="w-full border-2 border-slate-200 p-5 rounded-2xl text-2xl font-black bg-white focus:border-emerald-500 outline-none transition-all shadow-sm" 
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">Área / Depto Destino</label>
                  <input 
                    type="text" 
                    value={formData.areaDestino} 
                    onChange={e => setFormData(prev => ({...prev, areaDestino: e.target.value}))} 
                    className="w-full border-2 border-slate-200 p-5 rounded-2xl text-xl font-black bg-white focus:border-blue-500 outline-none transition-all shadow-sm" 
                    placeholder="ADMINISTRACIÓN" 
                  />
                </div>
              </div>
              <label className="text-[10px] font-black text-slate-400 uppercase mb-2 block tracking-widest">Notas Adicionales de Auditoría</label>
              <textarea 
                value={formData.observaciones} 
                onChange={e => setFormData(prev => ({...prev, observaciones: e.target.value}))} 
                className="w-full border-2 border-slate-200 p-5 rounded-[2rem] text-lg h-40 outline-none focus:border-blue-500 font-medium bg-white shadow-sm transition-all" 
                placeholder="Describa daños, faltantes o condiciones especiales aquí..."
              ></textarea>
            </section>

            <button 
              type="submit" 
              disabled={isSaving} 
              className="w-full bg-blue-900 text-white font-black py-7 rounded-[2rem] shadow-2xl transition-all active:scale-[0.98] uppercase tracking-[0.4em] flex items-center justify-center gap-4 border-b-8 border-blue-950 mb-12 hover:bg-blue-800"
            >
              <i className="fas fa-cloud-upload-alt text-xl"></i> VALIDAR Y ARCHIVAR
            </button>
          </form>
        )}

        {activeTab === AppTab.HISTORY && (
          <div className="space-y-6 animate-fadeIn">
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200">
               <div className="flex justify-between items-center mb-6">
                 <h3 className="text-blue-900 font-black text-xs flex items-center gap-2 uppercase tracking-widest">
                  <i className="fas fa-database text-blue-600"></i> Repositorio Maestro
                </h3>
                <button onClick={() => setShowSyncInfo(!showSyncInfo)} className="text-blue-600 text-[10px] font-black uppercase tracking-widest bg-blue-50 px-4 py-2 rounded-xl border border-blue-100 hover:bg-blue-100 transition-colors">
                  {showSyncInfo ? 'Ocultar Guía' : '¿Cómo Sincronizar?'}
                </button>
               </div>

               {showSyncInfo && (
                 <div className="mb-6 p-5 bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-100 text-xs leading-relaxed animate-slideDown shadow-inner">
                   <p className="font-black text-blue-900 mb-3 uppercase tracking-widest border-b border-blue-200 pb-2"><i className="fas fa-network-wired mr-2"></i> Flujo de Colaboración:</p>
                   <ul className="space-y-3 text-blue-800 font-bold">
                     <li className="flex gap-3"><span className="bg-blue-600 text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">1</span> Exporte su Base de Datos para generar un archivo .json único.</li>
                     <li className="flex gap-3"><span className="bg-blue-600 text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">2</span> Comparta el archivo con el Administrador o Auditor Líder.</li>
                     <li className="flex gap-3"><span className="bg-blue-600 text-white w-5 h-5 flex items-center justify-center rounded-full text-[10px]">3</span> Use "Importar" para fusionar datos de múltiples dispositivos sin duplicados.</li>
                   </ul>
                 </div>
               )}

              <div className="grid grid-cols-2 gap-4">
                 <button onClick={handleExportDB} className="bg-blue-700 text-white font-black text-[10px] py-5 rounded-2xl flex flex-col items-center gap-3 shadow-xl active:scale-95 transition-all uppercase tracking-widest hover:bg-blue-800">
                   <i className="fas fa-file-export text-2xl"></i> Backup Sync (JSON)
                 </button>
                 <button onClick={() => fileInputRef.current?.click()} className="bg-indigo-700 text-white font-black text-[10px] py-5 rounded-2xl flex flex-col items-center gap-3 shadow-xl active:scale-95 transition-all uppercase tracking-widest hover:bg-indigo-800">
                   <i className="fas fa-file-import text-2xl"></i> Unir Dispositivos
                 </button>
                 <input type="file" ref={fileInputRef} onChange={handleImportDB} accept=".json" className="hidden" />
              </div>
              <button onClick={exportToExcel} className="w-full mt-4 bg-emerald-600 text-white font-black text-xs py-5 rounded-2xl flex items-center justify-center gap-4 shadow-xl active:scale-95 transition-all uppercase tracking-widest hover:bg-emerald-700">
                <i className="fas fa-file-excel text-2xl"></i> Exportar REPORTE MULTIMEDIA (XLSX)
              </button>
            </section>

            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white p-7 rounded-[2rem] shadow-sm border border-slate-100 flex items-center gap-5">
                <div className="bg-blue-50 text-blue-600 w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shadow-inner border border-blue-100"><i className="fas fa-box"></i></div>
                <div><p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Total Inventario</p><p className="text-3xl font-black text-blue-900 leading-none">{records.length}</p></div>
              </div>
              <div className="bg-white p-7 rounded-[2rem] shadow-sm border border-slate-100 flex items-center gap-5">
                <div className="bg-rose-50 text-rose-600 w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shadow-inner border border-rose-100"><i className="fas fa-exclamation-triangle"></i></div>
                <div><p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Discrepancias</p><p className="text-3xl font-black text-rose-600 leading-none">{records.filter(r => !r.coincide).length}</p></div>
              </div>
            </div>

            <div className="space-y-4">
              <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] pl-4">Registros Recientes</h4>
              {records.map(record => (
                <div key={record.uuid} onClick={() => { setSelectedRecord(record); setActiveTab(AppTab.DETAIL); }} className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm flex items-center justify-between hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer group">
                  <div className="flex items-center gap-6">
                    <div className={`w-16 h-16 rounded-2xl flex items-center justify-center text-white text-2xl shadow-lg transition-transform group-hover:scale-110 ${record.coincide ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'}`}>
                      <i className={`fas ${record.coincide ? 'fa-check-double' : 'fa-triangle-exclamation'}`}></i>
                    </div>
                    <div>
                      <p className="font-black text-lg text-slate-800 tracking-tighter uppercase">{record.serieEquipo || 'SIN S/N'}</p>
                      <p className="text-[11px] text-slate-400 font-bold uppercase tracking-widest mt-1">{record.modelo} • {record.areaDestino || 'N/D'}</p>
                    </div>
                  </div>
                  <i className="fas fa-chevron-right text-slate-200 group-hover:text-blue-500 transition-colors"></i>
                </div>
              ))}
              {records.length === 0 && (
                <div className="py-24 text-center">
                  <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-6 border border-slate-200 shadow-inner">
                    <i className="fas fa-folder-open text-4xl text-slate-200"></i>
                  </div>
                  <p className="text-slate-400 font-black text-xs uppercase tracking-[0.2em]">Repositorio vacío</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === AppTab.DETAIL && selectedRecord && (
          <div className="space-y-8 animate-fadeIn">
            <div className="flex justify-between items-center">
              <button onClick={() => setActiveTab(AppTab.HISTORY)} className="text-slate-500 font-black text-[11px] flex items-center gap-3 uppercase tracking-widest hover:text-blue-900 transition-colors bg-white px-5 py-3 rounded-2xl shadow-sm border border-slate-200">
                <i className="fas fa-long-arrow-left"></i> Panel de Control
              </button>
              <button onClick={exportToPDF} className="bg-blue-600 text-white px-8 py-3 rounded-2xl text-xs font-black uppercase tracking-widest shadow-xl active:scale-95 transition-all hover:bg-blue-700">
                <i className="fas fa-file-pdf mr-3"></i> Acta de Recepción PDF
              </button>
            </div>

            {/* REPORTE TÉCNICO COMPLETO */}
            <div ref={reportRef} className="bg-white p-12 rounded-[3rem] shadow-2xl border border-slate-200 relative overflow-hidden">
               <div className={`absolute top-0 right-0 px-12 py-5 rounded-bl-[3rem] text-xs font-black uppercase tracking-[0.2em] shadow-xl ${selectedRecord.coincide ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>
                 {selectedRecord.coincide ? 'AUDITORÍA VALIDADA' : 'AUDITORÍA FALLIDA'}
               </div>
               
               <div className="mb-12 border-b-4 border-blue-900 pb-10">
                  <div className="flex items-center gap-4 mb-6">
                    <i className="fas fa-print text-4xl text-blue-900"></i>
                    <div>
                      <h2 className="text-4xl font-black text-blue-900 leading-none tracking-tighter uppercase mb-1">Certificado Técnico</h2>
                      <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Gestión de Inventario Institucional</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-[10px] font-mono font-bold text-slate-300 uppercase tracking-widest">
                    <span>UUID: {selectedRecord.uuid}</span>
                    <span className="text-right">REG: {new Date(selectedRecord.fechaRegistro).toLocaleString()}</span>
                  </div>
               </div>

               <div className="grid grid-cols-2 gap-10 mb-12">
                 <div className="space-y-8">
                   <div>
                     <p className="text-[11px] font-black text-slate-300 uppercase tracking-widest mb-2">Modelo y Marca</p>
                     <p className="font-black text-2xl text-slate-800 uppercase tracking-tighter leading-none">{selectedRecord.marca} {selectedRecord.modelo}</p>
                   </div>
                   <div>
                     <p className="text-[11px] font-black text-slate-300 uppercase tracking-widest mb-2">Serie Embalaje (Caja)</p>
                     <p className="font-mono font-black text-2xl text-slate-800 border-l-4 border-orange-500 pl-4 leading-none">{selectedRecord.serieCaja}</p>
                   </div>
                   <div>
                     <p className="text-[11px] font-black text-slate-300 uppercase tracking-widest mb-2">Serie Equipo (Chasis)</p>
                     <p className="font-mono font-black text-2xl text-slate-800 border-l-4 border-blue-500 pl-4 leading-none">{selectedRecord.serieEquipo}</p>
                   </div>
                 </div>
                 <div className="space-y-8 text-right">
                   <div>
                     <p className="text-[11px] font-black text-slate-300 uppercase tracking-widest mb-2">Lectura de Contador</p>
                     <p className="font-black text-5xl text-blue-600 leading-none tracking-tighter">{selectedRecord.contadorInicial.toLocaleString()}</p>
                   </div>
                   <div>
                     <p className="text-[11px] font-black text-slate-300 uppercase tracking-widest mb-2">Área Destino</p>
                     <p className="font-black text-xl text-slate-800 uppercase leading-none">{selectedRecord.areaDestino || 'N/A'}</p>
                   </div>
                   <div>
                     <p className="text-[11px] font-black text-slate-300 uppercase tracking-widest mb-2">Estado Reportado</p>
                     <p className={`font-black text-xl uppercase leading-none ${selectedRecord.estadoFisico === 'OK' ? 'text-emerald-600' : 'text-rose-600'}`}>{selectedRecord.estadoFisico}</p>
                   </div>
                 </div>
               </div>

               <div className="bg-slate-50 p-8 rounded-[2rem] border border-slate-100 mb-12 shadow-inner">
                 <p className="text-[11px] font-black text-blue-900 uppercase tracking-widest mb-6 border-b border-blue-100 pb-3"><i className="fas fa-tasks mr-2"></i> Inspección Técnica Detallada</p>
                 <div className="grid grid-cols-2 gap-y-4">
                   {[
                     {l: 'Accesorios en Caja', v: selectedRecord.accesoriosCompletos},
                     {l: 'Prueba de Encendido', v: selectedRecord.pruebaFuncional},
                     {l: 'Consumibles Instalados', v: selectedRecord.tonerInstalado},
                     {l: 'Gavetas Completas', v: selectedRecord.bandejasCompletas},
                     {l: 'Alimentación Original', v: selectedRecord.cablePoderOriginal},
                     {l: 'Copia de Auditoría', v: selectedRecord.copiaPrueba},
                     {l: 'Ausencia de Golpes', v: selectedRecord.sinDanos},
                   ].map((item, idx) => (
                     <div key={idx} className="flex items-center gap-4">
                       <div className={`w-6 h-6 rounded-full flex items-center justify-center text-white text-[10px] ${item.v ? 'bg-emerald-500 shadow-emerald-200' : 'bg-rose-500 shadow-rose-200'} shadow-lg`}>
                         <i className={`fas ${item.v ? 'fa-check' : 'fa-times'}`}></i>
                       </div>
                       <span className="text-xs font-bold text-slate-600 uppercase tracking-tight">{item.l}</span>
                     </div>
                   ))}
                 </div>
               </div>

               <div className="mb-12">
                 <p className="text-[11px] font-black text-slate-300 uppercase tracking-[0.3em] mb-8 border-l-4 border-slate-200 pl-4">Evidencia Digital de Auditoría</p>
                 <div className="grid grid-cols-3 gap-6">
                   {selectedRecord.fotos.map(photo => (
                     <div key={photo.id} className="aspect-square bg-white rounded-3xl overflow-hidden border-4 border-white shadow-2xl relative transform hover:scale-105 transition-transform">
                       <img src={photo.dataUrl} className="w-full h-full object-cover" alt={photo.type} />
                       <div className="absolute bottom-4 left-4 right-4 bg-black/60 text-white text-[10px] py-2 rounded-xl backdrop-blur-md uppercase font-black text-center tracking-widest border border-white/20">{photo.type}</div>
                     </div>
                   ))}
                 </div>
               </div>

               <div className="bg-blue-50 p-8 rounded-[2rem] border-2 border-blue-100">
                 <p className="text-[11px] font-black text-blue-600 uppercase tracking-widest mb-4">Observaciones del Auditor</p>
                 <p className="text-lg text-slate-800 leading-relaxed font-bold italic">
                   {selectedRecord.observaciones ? `"${selectedRecord.observaciones}"` : "El equipo cumple con todos los estándares institucionales de recepción sin observaciones adicionales registradas."}
                 </p>
               </div>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-200 h-28 flex items-center justify-around z-40 px-10 safe-area-inset-bottom shadow-[0_-15px_40px_rgba(0,0,0,0.1)] rounded-t-[3rem]">
        <button onClick={() => { setActiveTab(AppTab.NEW_RECORD); setSelectedRecord(null); }} className={`flex flex-col items-center gap-2 transition-all group ${activeTab === AppTab.NEW_RECORD ? 'text-blue-700 scale-110' : 'text-slate-400'}`}>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-1 transition-all shadow-xl group-active:scale-90 ${activeTab === AppTab.NEW_RECORD ? 'bg-blue-100 text-blue-700 border-2 border-blue-200' : 'bg-slate-50 text-slate-400 border border-slate-100'}`}><i className="fas fa-plus-square text-2xl"></i></div>
          <span className="text-[10px] font-black uppercase tracking-widest">Recepción</span>
        </button>
        <button onClick={() => { setActiveTab(AppTab.HISTORY); setSelectedRecord(null); }} className={`flex flex-col items-center gap-2 transition-all group ${activeTab === AppTab.HISTORY ? 'text-blue-700 scale-110' : 'text-slate-400'}`}>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-1 transition-all shadow-xl group-active:scale-90 ${activeTab === AppTab.HISTORY ? 'bg-blue-100 text-blue-700 border-2 border-blue-200' : 'bg-slate-50 text-slate-400 border border-slate-100'}`}><i className="fas fa-archive text-2xl"></i></div>
          <span className="text-[10px] font-black uppercase tracking-widest">Registros</span>
        </button>
      </nav>

      {isCameraOpen && (
        <CameraView title={`Captura: ${cameraPurpose}`} onCapture={handleCapture} onClose={() => setIsCameraOpen(false)} />
      )}
    </div>
  );
};

export default App;
