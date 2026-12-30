'use strict';
const { createApp } = require('./app');

// `npm start -- 4000` works in every shell; PORT=4000 does not work in Windows cmd.
const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 3000;
const { server, shutdown } = createApp(process.env.DB_FILE ? { dbFile: process.env.DB_FILE } : {});

server.listen(PORT, () => {
  console.log(`
  CUI Clinic Booking API  —  Variant 3 (Clinic Slot / Appointment / slot:taken)
  REST      http://localhost:${PORT}/api
  Live SSE  http://localhost:${PORT}/api/events?token=<JWT>

  Demo accounts
    admin@cui.edu.pk          admin123     admin
    ayesha.staff@cui.edu.pk   staff123     staff
    izza@student.cui.edu.pk   student123   student
    ali@student.cui.edu.pk    student123   student
    student1                  pass1234     student  (/api/v1)
    staff1                    pass1234     staff    (/api/v1)
`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    shutdown(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  });
}
