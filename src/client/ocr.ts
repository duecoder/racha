import { createWorker } from 'tesseract.js'

export async function readReceiptText(image: string, onProgress: (fraction: number) => void): Promise<string> {
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr',
    langPath: '/ocr/lang',
    logger: (message: { status: string; progress: number }) => {
      if (message.status === 'recognizing text') onProgress(message.progress)
    },
  })
  try {
    await worker.setParameters({ preserve_interword_spaces: '1' })
    const result = await worker.recognize(image)
    return result.data.text
  } finally {
    await worker.terminate()
  }
}
