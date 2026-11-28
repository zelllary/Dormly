// Observation only: preserve transport arguments, result, and original error.
// Exclude addresses, message bodies, tokens, credentials, and SMTP responses.
import nodemailer from 'nodemailer';
const create=nodemailer.createTransport;
nodemailer.createTransport=function(...args) {
  const transport=create.apply(this,args);
  const send=transport.sendMail;
  transport.sendMail=async function(...mailArgs) {
    try {return await send.apply(this,mailArgs);}
    catch(error) {
      console.error('QA_SMTP_ERROR',JSON.stringify({name:error.name,code:error.code,command:error.command,responseCode:error.responseCode}));
      throw error;
    }
  };
  return transport;
};
