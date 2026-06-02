import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from 'src/database/prisma.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { MailService } from 'src/mail/mail.service';
import { calculateLevel } from 'common/utils/calculationxp';
import { UploadService } from 'src/upload/upload.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
    private readonly uploadService: UploadService,
  ) {}

  private async generateTokens(payload: any) {
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: process.env.JWT_SECRET,
      expiresIn: '5h',
    });

    const refreshToken = await this.jwtService.signAsync(payload, {
      secret: process.env.JWT_SECRET,
      expiresIn: '7d',
    });

    return { accessToken, refreshToken };
  }

  async signup(dto: any) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new BadRequestException('User already exists');
    }

    if (dto.role === 'admin') {
      throw new BadRequestException('Cannot sign up as admin');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const freePlan =
      dto.role === 'teacher'
        ? await this.prisma.subscriptionPlan.findFirst({
            where: {
              type: 'FREE',
              isActive: true,
            },
          })
        : null;

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          password: hashedPassword,
          role: dto.role,
          isOnboarded: true,
        },
      });

      if (dto.role === 'student') {
        await tx.studentProfile.create({
          data: {
            userId: user.id,
            username: dto.username,
          },
        });
      }

      if (dto.role === 'teacher') {
        await tx.teacherProfile.create({
          data: {
            userId: user.id,
            subject: dto.subject,
            institution: dto.institution,
            bio: dto.bio,
          },
        });

        if (!freePlan) {
          throw new BadRequestException('Free plan not configured');
        }

        await tx.userSubscription.create({
          data: {
            userId: user.id,
            planId: freePlan.id,
            billingStatus: 'ACTIVE',
            billingCycle: null,
            boughtPrice: 0,
            discountAmount: 0,
            finalPrice: 0,
          },
        });
      }

      return user;
    });

    const { password, ...updatedUser } = result;

    return {
      updatedUser,
      message: 'Signup successful',
    };
  }

  async signin(dto: any) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isMatch = await bcrypt.compare(dto.password, user.password);

    if (!isMatch) throw new UnauthorizedException('Invalid credentials');

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      isOnboarded: user.isOnboarded,
    };

    const tokens = await this.generateTokens(payload);

    return {
      user,
      ...tokens,
    };
  }

  async googleLogin(req: any) {
    const googleUser = req.user;

    let user = await this.prisma.user.findUnique({
      where: { email: googleUser.email },
    });

    if (!user) {
      user = await this.prisma.$transaction(async (tx) => {
        const createdUser = await tx.user.create({
          data: {
            email: googleUser.email,
            firstName: googleUser.firstName,
            lastName: googleUser.lastName,
            role: googleUser.roleIntent || 'student',
            isOnboarded: false,
          },
        });

        if ((googleUser.roleIntent || 'student') === 'teacher') {
          const freePlan = await tx.subscriptionPlan.findFirst({
            where: {
              type: 'FREE',
              isActive: true,
            },
          });

          if (freePlan) {
            await tx.userSubscription.create({
              data: {
                userId: createdUser.id,
                planId: freePlan.id,
                billingStatus: 'ACTIVE',
                billingCycle: null,
                boughtPrice: 0,
                discountAmount: 0,
                finalPrice: 0,
              },
            });
          }
        }

        return createdUser;
      });
    }

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      isOnboarded: user.isOnboarded,
    };

    const tokens = await this.generateTokens(payload);

    return { user, ...tokens };
  }

  async forgetPassword(dto: any) {
    const email = dto.email.trim();
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) throw new NotFoundException('No user found with this email');

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    await this.prisma.user.update({
      where: { email },
      data: {
        otpCode: otp,
        otpExpiresAt,
      },
    });

    await this.mailService.sendOtpMail(email, otp);

    return {
      message: 'OTP sent to your email',
    };
  }

  async verifyOtp(dto: any) {
    const email = dto.email.trim();
    const otp = dto.otp.trim();

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new NotFoundException('No user found with this email');
    }

    if (!user.otpCode || user.otpCode !== otp) {
      throw new BadRequestException('Invalid OTP code');
    }

    if (!user.otpExpiresAt || user.otpExpiresAt < new Date()) {
      throw new BadRequestException('OTP code has expired');
    }

    return { success: true, message: 'OTP verified successfully' };
  }

  async resetPassword(dto: any) {
    const email = dto.email.trim();
    const otp = dto.otp.trim();

    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new NotFoundException('No user found with this email');
    }

    if (!user.otpCode || user.otpCode !== otp) {
      throw new BadRequestException('Invalid OTP code');
    }

    if (!user.otpExpiresAt || user.otpExpiresAt < new Date()) {
      throw new BadRequestException('OTP code has expired');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    await this.prisma.user.update({
      where: { email },
      data: {
        password: hashedPassword,
        otpCode: null,
        otpExpiresAt: null,
      },
    });

    return {
      message: 'Password reset successful',
    };
  }

  async refreshToken(dto: any) {
    try {
      const payload = await this.jwtService.verifyAsync(dto.refreshToken, {
        secret: process.env.JWT_SECRET,
      });

      // IMPORTANT: Remove iat and exp so the new token gets fresh ones
      const { iat, exp, ...cleanPayload } = payload;

      return this.generateTokens(cleanPayload);
    } catch (error) {
      const err = error as { message?: string };
      // This will help you see if the refresh token itself is expired
      console.error('JWT Verification Error:', err.message);
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  async checkUsername(username: string) {
    if (!username) {
      return { available: false };
    }

    const existing = await this.prisma.studentProfile.findUnique({
      where: { username },
    });

    return {
      available: !existing,
    };
  }

  async completeProfile(userId: string, dto: any) {
    // 1. Check if user exists
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) throw new NotFoundException('User not found');

    // 2. Use UPSERT instead of update to handle missing profile records
    if (user.role === 'student') {
      await this.prisma.studentProfile.upsert({
        where: { userId: userId },
        // If profile doesn't exist, create it
        create: {
          userId: userId,
          username: dto.username,
        },
        // If profile exists, update it
        update: {
          username: dto.username,
        },
      });
    }

    if (user.role === 'teacher') {
      await this.prisma.teacherProfile.upsert({
        where: { userId: userId },
        create: {
          userId: userId,
          subject: dto.subject,
          institution: dto.institution,
          bio: dto.bio,
        },
        update: {
          subject: dto.subject,
          institution: dto.institution,
          bio: dto.bio,
        },
      });
    }

    // 3. Finally, update the User's onboarded status
    // We do this separately to ensure it happens regardless of the profile type
    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: { isOnboarded: true },
    });

    // 4. Generate new tokens with the updated isOnboarded: true payload
    const payload = {
      sub: updatedUser.id,
      email: updatedUser.email,
      role: updatedUser.role,
      isOnboarded: true,
    };

    const tokens = await this.generateTokens(payload);

    return {
      user: updatedUser,
      ...tokens,
    };
  }

  async findStudent(identifier: string) {
    const value = identifier.trim();

    console.log('Searching for student with identifier:', value);

    const student = await this.prisma.studentProfile.findFirst({
      where: {
        OR: [
          {
            username: {
              contains: value,
              mode: 'insensitive',
            },
          },
          {
            user: {
              OR: [
                { email: { contains: value, mode: 'insensitive' } },
                { firstName: { contains: value, mode: 'insensitive' } },
                { lastName: { contains: value, mode: 'insensitive' } },
              ],
            },
          },
        ],
      },
      select: {
        username: true,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            avatarUrl: true,
          },
        },
      },
    });

    console.log('Student result:', student);

    return student;
  }

  async myProfile(userId: string) {
  const user = await this.prisma.user.findUnique({
    where: { id: userId },
    include: {
      student: true,
      teacher: true,
    },
  });

  if (!user) {
    throw new NotFoundException("User not found");
  }

  // STUDENT RESPONSE
  if (user.role === "student" && user.student) {
    const levelInfo = calculateLevel(user.student.totalXp);

    return {
      role: "student",
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      username: user.student.username,
      totalXp: user.student.totalXp,
      avatarUrl: user.avatarUrl,

      level: levelInfo.level,
      xpIntoLevel: levelInfo.xpIntoLevel,
      xpNeededForNextLevel: levelInfo.xpNeededForNextLevel,
      progressPercentage: levelInfo.progressPercentage,
    };
  }

  // TEACHER RESPONSE
  if (user.role === "teacher" && user.teacher) {
    return {
      role: "teacher",
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      avatarUrl: user.avatarUrl,
      teacherProfile: {
        subject: user.teacher.subject,
        institution: user.teacher.institution,
        bio: user.teacher.bio,
      },
    };
  }

  // ADMIN OR OTHER
  return {
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
  };
}

async updateProfile(userId: string, dto: any, file?: Express.Multer.File) {
  const user = await this.prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new NotFoundException("User not found");
  }

  let firstName = user.firstName;
  let lastName = user.lastName;

  if (dto.displayName) {
    const parts = dto.displayName.trim().split(/\s+/);
    firstName = parts[0];
    lastName = parts.slice(1).join(" ") || "";
  } else {
    if (dto.firstName !== undefined) firstName = dto.firstName;
    if (dto.lastName !== undefined) lastName = dto.lastName;
  }

  const email = dto.email !== undefined ? dto.email : user.email;

  // Check email uniqueness if email is changing
  if (email !== user.email) {
    const existingEmail = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existingEmail) {
      throw new BadRequestException("Email already in use");
    }
  }

  let avatarUrl = user.avatarUrl;
  if (file) {
    avatarUrl = await this.uploadService.uploadSingleImage(file, 'profile_images');
  }

  const bio = dto.bio !== undefined ? dto.bio : user.bio;

  const updatedUser = await this.prisma.user.update({
    where: { id: userId },
    data: {
      firstName,
      lastName,
      email,
      avatarUrl,
      bio,
    },
  });

  if (updatedUser.role === "student" && dto.username !== undefined) {
    // Check username uniqueness if changing
    const student = await this.prisma.studentProfile.findUnique({
      where: { userId },
    });
    if (student && student.username !== dto.username) {
      const existingUsername = await this.prisma.studentProfile.findUnique({
        where: { username: dto.username },
      });
      if (existingUsername) {
        throw new BadRequestException("Username already in use");
      }

      await this.prisma.studentProfile.update({
        where: { userId },
        data: { username: dto.username },
      });
    }
  }

  if (updatedUser.role === "teacher") {
    await this.prisma.teacherProfile.upsert({
      where: { userId },
      create: {
        userId,
        subject: dto.subject || "",
        institution: dto.institution || "",
        bio: dto.bio || "",
      },
      update: {
        subject: dto.subject !== undefined ? dto.subject : undefined,
        institution: dto.institution !== undefined ? dto.institution : undefined,
        bio: dto.bio !== undefined ? dto.bio : undefined,
      },
    });
  }

  return this.myProfile(userId);
}

async changePassword(userId: string, dto: any) {
  const user = await this.prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new NotFoundException("User not found");
  }

  if (!user.password) {
    throw new BadRequestException("Cannot change password for social login users");
  }

  const isMatch = await bcrypt.compare(dto.currentPassword, user.password);
  if (!isMatch) {
    throw new BadRequestException("Incorrect current password");
  }

  const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
  await this.prisma.user.update({
    where: { id: userId },
    data: { password: hashedPassword },
  });

  return { success: true, message: "Password updated successfully" };
}
}
