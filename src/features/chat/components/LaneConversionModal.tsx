import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LaneConversionModalProps {
  show: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function LaneConversionModal({ show, onConfirm, onCancel }: LaneConversionModalProps) {
  if (!show) return null;

  return (
    <div className="absolute inset-0 bg-slate-900/50 z-50 flex items-center justify-center backdrop-blur-sm p-4">
      <div className="bg-white rounded-lg shadow-xl p-6 max-w-md w-full border border-slate-200">
        <div className="flex items-start gap-4 mb-4">
          <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center flex-shrink-0">
            <AlertCircle className="w-6 h-6 text-indigo-600" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Tambahkan Swimlane?
            </h3>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Menambahkan swimlane akan merestrukturisasi diagram yang ada secara menyeluruh.
              Struktur sebelumnya akan digantikan. Lanjutkan konversi?
            </p>
          </div>
        </div>
        
        <div className="flex gap-3 justify-end pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
            className="text-slate-600 border-slate-300 hover:bg-slate-50"
          >
            Batalkan
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onConfirm}
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            Ya, Lanjutkan
          </Button>
        </div>
      </div>
    </div>
  );
}
