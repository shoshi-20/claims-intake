import {useSession} from '../features/auth/useSession';
import AllClaims from '../features/claims/pages/AllClaims';
import MyClaims from '../features/claims/pages/MyClaims';

const ClaimsRoute = () => (useSession().data?.role === 'adjuster' ? <AllClaims /> : <MyClaims />);

export default ClaimsRoute;
