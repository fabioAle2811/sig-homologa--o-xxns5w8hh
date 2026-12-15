// Hook para garantir que e-mails de recuperação de senha usem a rota /redefinir-senha
// em vez da antiga /reset-password (preservando o domínio de produção e os parâmetros do link).

onMailerRecordPasswordResetSend((e) => {
  if (e.message && e.message.html) {
    if (e.message.html.includes('/reset-password')) {
      e.message.html = e.message.html.replace(/\/reset-password/g, '/redefinir-senha')
    }
  }
  if (e.message && e.message.text) {
    if (e.message.text.includes('/reset-password')) {
      e.message.text = e.message.text.replace(/\/reset-password/g, '/redefinir-senha')
    }
  }
  e.next()
})
