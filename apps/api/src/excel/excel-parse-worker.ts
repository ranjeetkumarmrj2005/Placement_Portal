import { parentPort, workerData } from 'node:worker_threads';
import type { ExcelUploadLimits } from '@placemd/contracts';
import { parseEligibilityWorkbookDirect } from './ooxml-parser.js';
import { ExcelSecurityError } from './zip-preflight.js';

interface WorkerPayload {
  bufferBytes: Uint8Array;
  limits: ExcelUploadLimits;
  preferredSheetName: string | null;
}

async function run(): Promise<void> {
  const input = workerData as WorkerPayload;
  try {
    const parsed = await parseEligibilityWorkbookDirect(
      Buffer.from(input.bufferBytes),
      input.limits,
      input.preferredSheetName,
    );
    parentPort?.postMessage({
      ok: true,
      data: {
        selectedSheetName: parsed.selectedSheetName,
        availableSheets: parsed.availableSheets,
        meta: parsed.meta,
        headerRowNumber: parsed.headerRowNumber,
        columnMap: parsed.columnMap,
        dataRows: parsed.dataRows.map((r) => ({
          excelRowNumber: r.excelRowNumber,
          cells: Array.from(r.cells.entries()),
        })),
      },
    });
  } catch (err) {
    if (err instanceof ExcelSecurityError) {
      parentPort?.postMessage({
        ok: false,
        error: { code: err.code, message: err.message, status: err.status },
      });
    } else {
      parentPort?.postMessage({
        ok: false,
        error: {
          code: 'INVALID_FILE_FORMAT',
          message: 'Workbook could not be parsed safely.',
          status: 422,
        },
      });
    }
  }
}

void run();
