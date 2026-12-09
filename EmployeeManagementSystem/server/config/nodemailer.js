import {createTransport} from "nodemailer";

// Create a transporter using SMTP
const transporter = createTransport({
  host: "smtp-relay.brevo.com",
  port: 587,
  secure: false, // use STARTTLS (upgrade connection to TLS after connecting)
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const sendEmail = async ({ to, subject, body }) => {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SENDER_EMAIL) {
    throw new Error("Missing SMTP_USER, SMTP_PASS or SENDER_EMAIL in .env");
  }

  const response = await transporter.sendMail({
    from: process.env.SENDER_EMAIL,
    to,
    subject,
    html: body,
  });

  console.log("Email result:", response.messageId, "accepted:", response.accepted, "rejected:", response.rejected);

  if (response.rejected?.length) {
    throw new Error(`Email rejected for: ${response.rejected.join(", ")}`);
  }
  return response;
};

export default sendEmail;