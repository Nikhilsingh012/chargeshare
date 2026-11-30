import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { api } from '../api';

type Review = { id: string; rating: number; comment?: string | null; createdAt: string; author?: string | null };
type Booking = { id: string; chargerId: string; status: string };

export default function ChargerReviews({ id }: { id: string }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [average, setAverage] = useState(0);
  const [count, setCount] = useState(0);
  const [reviewable, setReviewable] = useState<string | null>(null);
  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ reviews: Review[]; averageRating: number; count: number }>(`/chargers/${id}/reviews`)
      .then((d) => { setReviews(d.reviews); setAverage(d.averageRating); setCount(d.count); })
      .catch(() => undefined);
    if (localStorage.getItem('charge-share-token')) {
      api<{ bookings: Booking[] }>('/me/bookings')
        .then((d) => { const b = d.bookings.find((x) => x.chargerId === id && x.status === 'completed'); if (b) setReviewable(b.id); })
        .catch(() => undefined);
    }
  }, [id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!reviewable) return; setError(''); setMessage('');
    try { await api(`/bookings/${reviewable}/review`, { method: 'POST', body: JSON.stringify({ rating: Number(rating), comment: comment.trim() || undefined }) }); setMessage('Review published.'); setReviewable(null); setComment(''); }
    catch (r) { setError(r instanceof Error ? r.message : 'Unable to submit review.'); }
  };

  return (
    <section className="form-card reviews-section">
      <header className="row-between"><h3>Ratings &amp; reviews</h3><span className="rating-summary"><Star size={16} /> {count ? average.toFixed(1) : '—'} ({count})</span></header>
      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}
      {reviews.length === 0 ? <p className="notice">No reviews yet.</p> : (
        <ul className="review-list">{reviews.map((r) => (
          <li key={r.id}><div className="stars">{Array.from({ length: 5 }).map((_, i) => <Star key={i} size={14} className={i < r.rating ? 'filled' : ''} />)}</div>{r.comment && <p>{r.comment}</p>}<span className="muted">{r.author ?? 'Driver'} · {new Date(r.createdAt).toLocaleDateString()}</span></li>
        ))}</ul>
      )}
      {reviewable && (
        <form className="stack-form" onSubmit={submit}>
          <label>Your rating
            <select value={rating} onChange={(e) => setRating(e.target.value)}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}</select>
          </label>
          <label>Comment<textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Share your experience (optional)" /></label>
          <button className="button primary" type="submit">Submit review</button>
        </form>
      )}
    </section>
  );
}