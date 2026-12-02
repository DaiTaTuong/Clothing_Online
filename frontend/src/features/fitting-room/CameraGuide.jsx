import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, LoaderCircle, Sun, Timer, X } from 'lucide-react';

const hints = {
  auto: 'Đứng giữa khung, giữ rõ mặt và hai vai.',
  full_body: 'Lùi ra xa để thấy đủ đầu và chân. Dùng hẹn giờ để vào vị trí.',
  half_body: 'Lấy từ đầu đến hông, giữ hai vai trong khung.',
  portrait_upper: 'Đưa mặt vào vùng tròn, lấy rõ cổ và hai vai.',
};

// Đây là hướng dẫn căn hình; việc xác nhận người/khuôn mặt thuộc API Bước 1.
function Silhouette({ framing }) {
  return (
    <svg className="camera-silhouette" viewBox="0 0 300 400" aria-hidden="true">
      {framing === 'portrait_upper' ? (
        <><ellipse cx="150" cy="140" rx="48" ry="62" /><path d="M50 320V280Q50 230 115 220L125 200M175 200L185 220Q250 230 250 280V320" /></>
      ) : framing === 'half_body' ? (
        <><ellipse cx="150" cy="80" rx="32" ry="42" /><path d="M125 120L120 135L75 150L50 315M175 120L180 135L225 150L250 315M95 160L105 335H195L205 160" /></>
      ) : (
        <><ellipse cx="150" cy="48" rx="22" ry="28" /><path d="M133 75L130 88L103 98L80 210L96 214L118 138L115 233L108 365H135L150 260L165 365H192L185 233L182 138L204 214L220 210L197 98L170 88L167 75" /></>
      )}
    </svg>
  );
}

export function CameraGuide({ framing, onCapture, onClose }) {
  const videoRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [light, setLight] = useState('checking');
  const [dimensions, setDimensions] = useState(null);
  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let stream;
    setReady(false);
    setError('');
    setLight('checking');
    setDimensions(null);

    async function openCamera() {
      try {
        // Trình duyệt chỉ cấp camera trên localhost hoặc HTTPS.
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Trình duyệt chưa hỗ trợ camera tại địa chỉ này. Hãy dùng localhost/HTTPS hoặc tải ảnh lên.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 768 }, height: { ideal: 1024 } },
        });
        // Người dùng có thể đóng khung trước khi hộp thoại cấp quyền kết thúc.
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      } catch (err) {
        stream?.getTracks().forEach(track => track.stop());
        if (cancelled) return;
        setReady(false);
        setCountdown(0);
        const messages = {
          NotAllowedError: 'Chưa có quyền camera. Hãy cấp quyền trong trình duyệt rồi thử lại, hoặc tải ảnh lên.',
          NotFoundError: 'Không tìm thấy máy ảnh. Bạn có thể tải ảnh từ thiết bị.',
          NotReadableError: 'Máy ảnh đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại.',
        };
        setError(messages[err.name] || err.message || 'Không thể mở máy ảnh. Vui lòng thử lại.');
      }
    }
    void openCamera();

    // Lấy mẫu nhỏ mỗi 600 ms để đo sáng, tránh xử lý toàn bộ video trên CPU.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const interval = setInterval(() => {
      const video = videoRef.current;
      if (!context || !video || video.readyState < 2 || !video.videoWidth) return;
      context.drawImage(video, 0, 0, 64, 64);
      const pixels = context.getImageData(0, 0, 64, 64).data;
      let luminance = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        luminance += .299 * pixels[i] + .587 * pixels[i + 1] + .114 * pixels[i + 2];
      }
      const average = luminance / (pixels.length / 4);
      setLight(average < 55 ? 'low' : average > 220 ? 'high' : 'good');
    }, 600);

    return () => {
      cancelled = true;
      clearInterval(interval);
      stream?.getTracks().forEach(track => track.stop());
    };
  }, [attempt]);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;
    // Không tạo ảnh đen khi người dùng bấm trước lúc video có khung hình.
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    onCapture(canvas.toDataURL('image/png'));
  }, [onCapture]);

  useEffect(() => {
    if (countdown === 0) return;
    const timer = setTimeout(() => {
      if (countdown === 1) {
        setCountdown(0);
        capturePhoto();
      } else setCountdown(countdown - 1);
    }, 1000);
    // Đóng camera hoặc hủy đếm ngược phải hủy cả lần chụp đang chờ.
    return () => clearTimeout(timer);
  }, [countdown, capturePhoto]);

  const lightLabels = { checking: 'Đang đo sáng…', low: 'Thiếu sáng — bật thêm đèn', high: 'Quá sáng — tránh nguồn sáng trực tiếp', good: 'Ánh sáng phù hợp' };
  return (
    <div className="camera-guide">
      <div className="camera-preview" style={{ aspectRatio: dimensions ? `${dimensions.width}/${dimensions.height}` : '3/4' }}>
        {/* Preview và ảnh chụp dùng cùng toàn bộ khung video, không cắt mất đầu/chân. */}
        <video ref={videoRef} autoPlay playsInline muted aria-label="Xem trước camera"
          onLoadedData={e => {
            setReady(true);
            setDimensions({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight });
          }}
          onError={() => { setError('Luồng camera bị gián đoạn. Hãy thử lại.'); setReady(false); setCountdown(0); }} />
        {ready && !error && <Silhouette framing={framing} />}
        {!ready && !error && <span className="camera-loading"><LoaderCircle size={20} className="spin" /> Đang mở camera…</span>}
        {countdown > 0 && <div className="camera-countdown" role="status" aria-live="assertive">{countdown}</div>}
      </div>
      {error ? <div className="camera-feedback" role="alert"><p>{error}</p><button className="text-button" onClick={() => setAttempt(n => n + 1)}>Thử mở lại camera</button></div> : (
        <div className="camera-feedback" role="status">
          <span className={`camera-light ${light}`}><Sun size={14} /> {lightLabels[light]}</span>
          <p>{hints[framing]}</p>
          {dimensions && <small>{dimensions.width} × {dimensions.height} · {dimensions.width > dimensions.height ? 'Khung ngang: lùi ra xa hoặc xoay thiết bị để lấy đủ người.' : 'Khung dọc phù hợp để căn người.'}</small>}
        </div>
      )}
      <div className="camera-controls">
        <button className="btn btn-primary" onClick={capturePhoto} disabled={!ready || !!error || countdown > 0}><Camera size={14} /> Chụp</button>
        {[3, 5].map(seconds => <button key={seconds} className="btn btn-outline" disabled={!ready || !!error || countdown > 0} onClick={() => setCountdown(seconds)}><Timer size={14} /> {seconds}s</button>)}
        {countdown > 0 && <button className="text-button" onClick={() => setCountdown(0)}>Hủy hẹn giờ</button>}
        <button className="text-button" onClick={onClose}><X size={14} /> Đóng camera</button>
      </div>
    </div>
  );
}
