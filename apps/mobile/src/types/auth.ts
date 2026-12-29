export interface RegisterRequest {
  email: string;
  password: string;
  full_name: string;
  timezone?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  timezone: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: UserResponse;
}

export interface UpdateUserRequest {
  full_name?: string;
  timezone?: string;
}
