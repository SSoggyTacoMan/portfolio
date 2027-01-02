// AI CODE START
const amsterdam = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Amsterdam', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
});

export function timeDifference(now) {
    // Compare wall clocks on the same UTC scale, including the date across midnight.
    const date = new Date(now);
    const parts = Object.fromEntries(amsterdam.formatToParts(date).map(p => [p.type, Number(p.value)]));
    const there = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    const here = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes());
    const diff = (here - there) / 60000;
    const hours = Math.floor(Math.abs(diff) / 60);
    const minutes = Math.abs(diff) % 60;
    const length = [hours && hours + 'h', minutes && minutes + 'm'].filter(Boolean).join(' ');
    const direction = diff > 0 ? ' ahead of me' : ' behind me';
    return diff ? "you're " + length + direction : 'same time :D';
}
// AI CODE END
