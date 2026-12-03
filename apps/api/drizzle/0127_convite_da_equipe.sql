-- Administração → equipe: conta convidada que ainda não criou a senha.
ALTER TYPE "public"."staff_status" ADD VALUE IF NOT EXISTS 'INVITED';
