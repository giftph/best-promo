import { Link } from 'react-router'
import { Pagina } from '../components/ui'

export const NaoEncontrada = () => (
  <Pagina titulo="Página não encontrada">
    <Link to="/" className="text-roxo-600 underline">
      Voltar às ofertas
    </Link>
  </Pagina>
)
