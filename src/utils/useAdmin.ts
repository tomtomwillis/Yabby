import { useRoleFlag } from './roleFlag';

export const useAdmin = (): { isAdmin: boolean; loading: boolean } => {
  const { granted, loading } = useRoleFlag('admin');
  return { isAdmin: granted, loading };
};
