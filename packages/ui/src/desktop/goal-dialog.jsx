import React, { useLayoutEffect, useRef, useState } from 'react';

// Writing goals: whole numbers of words; an empty box removes that goal.
export default function GoalDialog({ request, save, close }) {
  const dialog = useRef(null);
  const [values, setValues] = useState(() => request.fields.map(field => field.value ? String(field.value) : ''));
  useLayoutEffect(() => { dialog.current.showModal(); dialog.current.querySelector('input')?.select(); }, []);
  const numbers = values.map(value => value.replace(/[,\s.]/g, ''));
  const valid = numbers.every(value => value === '' || /^\d{1,7}$/.test(value));
  return <dialog ref={dialog} className="library-name-dialog goal-dialog" aria-label={request.title} onClose={close}>
    <form onSubmit={event => { event.preventDefault(); if (valid) { save(numbers.map(value => Number(value) || 0)); close(); } }}>
      <h2>{request.title}</h2>
      {request.message && <p>{request.message}</p>}
      {request.fields.map((field, index) => <label key={field.label}>{field.label}
        <input inputMode="numeric" value={values[index]} placeholder="No goal" aria-invalid={!valid || undefined}
          onChange={event => setValues(previous => previous.map((value, at) => at === index ? event.target.value : value))} /></label>)}
      <div className="library-name-actions">
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" className="primary" disabled={!valid}>Set Goal</button>
      </div>
    </form>
  </dialog>;
}
