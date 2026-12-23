document.getElementById('year').textContent = new Date().getFullYear();

const waitlistForm = document.getElementById('waitlistForm');
if (waitlistForm) {
  waitlistForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('email').value.trim();
    const note = document.getElementById('formNote');
    const button = waitlistForm.querySelector('button[type="submit"]');
    const honey = waitlistForm.querySelector('[name="_honey"]');
    if (honey.value) return;

    button.disabled = true;
    button.innerHTML = 'Sending…';
    note.textContent = 'Sending your request…';
    try {
      const response = await fetch('https://formsubmit.co/ajax/johnichebi8@gmail.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ email, _subject: 'PyFlix waitlist request', _template: 'table' })
      });
      const result = await response.json();
      if (!response.ok || result.success === 'false') throw new Error(result.message || 'Submission failed');
      note.textContent = 'Request sent. Thanks for your interest in PyFlix.';
      note.dataset.state = 'success';
      waitlistForm.reset();
    } catch {
      note.textContent = 'We couldn’t send that just now. Please email johnichebi8@gmail.com with “PyFlix waitlist” in the subject.';
      note.dataset.state = 'error';
    } finally {
      button.disabled = false;
      button.innerHTML = 'Request access <span aria-hidden="true">↗</span>';
    }
  });
}
