import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
      },
    });
  }

  // 🔑 Forgot Password OTP
  async sendOtpMail(to: string, otp: string) {
    const html = `
    <div style="font-family: Arial, sans-serif; padding:20px; border: 1px solid #eee; border-radius: 10px; max-width: 500px;">
      <h2 style="color: #2d89ef;">Password Reset OTP</h2>
      <p>Hello,</p>
      <p>You requested to reset your password. Use the following One-Time Password (OTP) to proceed with the password reset:</p>
      <div style="font-size:24px; font-weight:bold; background:#f0f4f9; padding:15px; text-align:center; border-radius:6px; letter-spacing:5px; margin:20px 0; color:#2d89ef;">
        ${otp}
      </div>
      <p>This code will expire in <b>10 minutes</b>.</p>
      <hr/>
      <p style="font-size:12px;color:#666;">
        If you didn’t request this code, you can safely ignore this email.
      </p>
    </div>
    `;

    await this.transporter.sendMail({
      from: `"English Learning" <${process.env.MAIL_USER}>`,
      to,
      subject: 'Your Password Reset OTP',
      html,
    });
  }
}
