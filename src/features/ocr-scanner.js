const TESSERACT_CDN_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const TESSERACT_SRI = "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F";
let tesseractLoadPromise = null;
export function loadTesseractOnDemand() {
    const win = window;
    if (win.Tesseract && typeof win.Tesseract.recognize === "function") {
        return Promise.resolve(win.Tesseract);
    }
    if (tesseractLoadPromise)
        return tesseractLoadPromise;
    tesseractLoadPromise = new Promise((resolve, reject) => {
        if (!navigator.onLine) {
            tesseractLoadPromise = null;
            reject(new Error("OCR इंजिन पहिल्यांदा लोड करण्यासाठी इंटरनेट आवश्यक आहे."));
            return;
        }
        const sc = document.createElement("script");
        sc.src = TESSERACT_CDN_URL;
        sc.integrity = TESSERACT_SRI;
        sc.async = true;
        sc.crossOrigin = "anonymous";
        const timer = setTimeout(() => {
            tesseractLoadPromise = null;
            sc.remove();
            reject(new Error("OCR लायब्ररी लोड होण्यास खूप वेळ लागला."));
        }, 15000);
        sc.onload = () => {
            clearTimeout(timer);
            if (win.Tesseract && typeof win.Tesseract.recognize === "function")
                resolve(win.Tesseract);
            else {
                tesseractLoadPromise = null;
                reject(new Error("OCR इंजिन सुरू होऊ शकले नाही."));
            }
        };
        sc.onerror = () => {
            clearTimeout(timer);
            tesseractLoadPromise = null;
            sc.remove();
            reject(new Error("OCR लायब्ररी डाउनलोड होऊ शकली नाही."));
        };
        document.head.appendChild(sc);
    });
    return tesseractLoadPromise;
}
