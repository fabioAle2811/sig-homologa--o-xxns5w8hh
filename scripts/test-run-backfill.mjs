import PocketBase from 'pocketbase'

const PB_URL = 'https://gestao-de-insumos-f9832.shrd00.internal.goskip.dev'

async function main() {
  const pb = new PocketBase(PB_URL)
  console.log('Testing auth with fabio@santodisco.com.br...')
  try {
    const authData = await pb
      .collection('users')
      .authWithPassword('fabio@santodisco.com.br', 'Skip@Pass')
    console.log(
      'Auth successful:',
      authData.record.email,
      authData.token ? 'token received' : 'no token',
    )
  } catch (err) {
    console.error('Auth failed:', err)
  }
}

main()
